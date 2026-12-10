import type { RagasAdapter, RagasSample } from "./adapter";
import { type MetricScores, mapScoresByIndex } from "./perSample";

/** The part of a graph run that scoring needs. */
export interface ScorableRun {
  index: number;
  question: string;
  answer: string;
  context: string[];
  reference?: string;
  error?: string;
}

type Evaluator = Pick<RagasAdapter, "evaluate">;

/**
 * Score every successful run in ONE Python process: one interpreter start, and
 * RAGAS can pack all samples × metrics into a single worker pool. A failed batch
 * degrades to per-sample evaluation instead of losing the whole run.
 *
 * `failed` holds runs whose answer exists but was never scored — they must not
 * be reported as an error-free score.
 */
export async function scoreRuns(
  runs: ScorableRun[],
  adapter: Evaluator,
): Promise<{ scored: Map<number, MetricScores>; failed: number[] }> {
  const scored = new Map<number, MetricScores>();
  const failed: number[] = [];
  const scorable = runs.filter((run) => !run.error);
  if (scorable.length === 0) return { scored, failed };

  const toSample = (run: ScorableRun): RagasSample => ({
    question: run.question,
    context: run.context,
    answer: run.answer,
    reference: run.reference || undefined,
  });

  try {
    const start = Date.now();
    const results = await adapter.evaluate(scorable.map(toSample));
    const { scored: mapped, unscored } = mapScoresByIndex(scorable, results.per_sample);
    for (const [index, scores] of mapped) scored.set(index, scores);
    failed.push(...unscored);
    if (results.per_sample.length !== scorable.length) {
      // The Python side can drop rows; matching by index already handles it,
      // but the count mismatch is worth saying out loud.
      console.warn(
        `⚠️  RAGAS returned ${results.per_sample.length} row(s) for ${scorable.length} sample(s); ${unscored.length} run(s) left unscored.`,
      );
    }
    console.log(
      `📊 RAGAS scored ${scorable.length} sample(s) in one batch (${((Date.now() - start) / 1000).toFixed(1)}s)`,
    );
    return { scored, failed };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`⚠️  Batch evaluation failed (${message.substring(0, 120)}). Retrying per sample.`);
  }

  for (const run of scorable) {
    try {
      const results = await adapter.evaluate([toSample(run)]);
      const { scored: mapped, unscored } = mapScoresByIndex([run], results.per_sample);
      for (const [index, scores] of mapped) scored.set(index, scores);
      if (unscored.length > 0) {
        console.error(`[${run.index + 1}] ❌ RAGAS returned no scores for this sample`);
        failed.push(run.index);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${run.index + 1}] ❌ RAGAS failed: ${message.substring(0, 120)}`);
      scored.set(run.index, {});
      failed.push(run.index);
    }
  }
  return { scored, failed };
}
