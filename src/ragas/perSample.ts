import type { RagasSampleResult } from "./adapter";

/** One sample's metric map; null means the metric was not computed. */
export type MetricScores = Record<string, number | null>;

/**
 * Attach batch rows to runs by the row's own `index`, never by position.
 *
 * `per_sample` can come back short or reordered (the Python side builds it from
 * a DataFrame), and positional matching silently scores the wrong sample or
 * leaves a run with `{}` while the summary still says "Successful". A scorable
 * run without any scores is a scoring failure, so it is reported as one.
 */
export function mapScoresByIndex(
  runs: readonly { index: number }[],
  perSample: readonly RagasSampleResult[],
): { scored: Map<number, MetricScores>; unscored: number[] } {
  const scored = new Map<number, MetricScores>();
  const unscored: number[] = [];

  runs.forEach((run, position) => {
    const row = perSample.find((candidate) => candidate.index === position);
    const scores: MetricScores = row ? { ...row.scores } : {};
    scored.set(run.index, scores);
    if (Object.keys(scores).length === 0) unscored.push(run.index);
  });

  return { scored, unscored };
}
