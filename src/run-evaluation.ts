import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { HumanMessage } from "@langchain/core/messages";
import { GRAPH_CONFIG, RAGAS_CONFIG } from "./config";
import { app } from "./graph";
import { RagasAdapter, type RagasSample } from "./ragas/adapter";
import { cacheKey, readCached, sourceFingerprint, writeCached } from "./ragas/evalCache";
import type { MetricScores } from "./ragas/perSample";
import { scoreRuns } from "./ragas/scoreRuns";
import { testDataset } from "./ragas/test-dataset";
import { requireFinalReport, type VerificationStatus } from "./state";

interface GraphRun {
  index: number;
  question: string;
  reference: string;
  answer: string;
  context: string[];
  latencyMs: number;
  /** verified / unverified / skipped, or 'unknown' for cache entries written before it was stored. */
  verificationStatus: VerificationStatus | "unknown";
  error?: string;
}

interface EvaluationResult extends GraphRun {
  ragasScores: MetricScores;
}

/** One graph invocation (or a cache hit) for a single dataset question. */
async function runGraph(sample: RagasSample, index: number, total: number): Promise<GraphRun> {
  const logPrefix = `[${index + 1}/${total}]`;
  const question = sample.question || "";
  console.log(`${logPrefix} Starting: "${question.substring(0, 50)}..."`);

  const base = {
    index,
    question,
    reference: sample.reference || "",
    answer: "",
    context: [] as string[],
    latencyMs: 0,
    verificationStatus: "unknown" as const,
  };

  try {
    const key = cacheKey(question, await sourceFingerprint());
    const cached = await readCached(key);

    if (cached) {
      const context = cached.researchData as string[];
      console.log(`${logPrefix} ⚡ Cache hit (${context.length} chunks)`);
      return {
        ...base,
        answer: cached.finalReport,
        context,
        verificationStatus:
          (cached.verificationStatus as VerificationStatus | undefined) ?? "unknown",
      };
    }

    const startTime = Date.now();
    const result = await app.invoke(
      { messages: [new HumanMessage(question)], userInput: question },
      {
        configurable: { thread_id: `eval-${Date.now()}-${index}` },
        recursionLimit: GRAPH_CONFIG.recursionLimit,
      },
    );
    const latencyMs = Date.now() - startTime;

    // Throws if the graph ended without a report — never substitute a placeholder.
    const { report: answer, verificationStatus } = requireFinalReport(result);
    const context = result.researchData ?? [];
    console.log(
      `${logPrefix} ✅ Graph done (${(latencyMs / 1000).toFixed(1)}s, ${context.length} chunks, ${verificationStatus})`,
    );

    // Cache only successful graph runs; errored invocations throw above.
    await writeCached(key, { finalReport: answer, researchData: context, verificationStatus });

    return { ...base, answer, context, latencyMs, verificationStatus };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`${logPrefix} ❌ Error: ${errorMessage.substring(0, 120)}`);
    return { ...base, error: errorMessage };
  }
}

/** Runs graph invocations in waves; each wave shares one thread budget. */
async function runGraphs(samples: RagasSample[], concurrency: number): Promise<GraphRun[]> {
  const runs: GraphRun[] = [];
  for (let i = 0; i < samples.length; i += concurrency) {
    const wave = samples.slice(i, i + concurrency);
    runs.push(...(await Promise.all(wave.map((s, j) => runGraph(s, i + j, samples.length)))));
  }
  return runs.sort((a, b) => a.index - b.index);
}

async function runEvaluation() {
  const metrics = RAGAS_CONFIG.defaultMetrics;
  const concurrency = RAGAS_CONFIG.concurrencyLimit;

  // EVAL_OFFSET/EVAL_LIMIT slice the dataset for cheap probing, e.g.
  // EVAL_OFFSET=14 EVAL_LIMIT=1 runs only one question.
  const offset = Number(process.env.EVAL_OFFSET) || 0;
  const limit = Number(process.env.EVAL_LIMIT) || testDataset.length;
  const dataset = testDataset.slice(offset, offset + limit);

  console.log("🔬 Starting Multi-Agent RAGAS Evaluation (Parallel)\n");
  console.log(`📊 Dataset size: ${dataset.length} queries`);
  console.log(`📈 Metrics: ${metrics.join(", ")}`);
  console.log(`🔄 Concurrency: ${concurrency}\n`);

  const ragasAdapter = new RagasAdapter({ metrics: [...metrics] });

  const startTime = Date.now();
  const runs = await runGraphs(dataset, concurrency);
  const { scored, failed: scoringFailures } = await scoreRuns(runs, ragasAdapter);
  const totalTime = Date.now() - startTime;

  const results: EvaluationResult[] = runs.map((run) => ({
    ...run,
    ragasScores: scored.get(run.index) ?? {},
  }));

  const errorCount = results.filter((r) => r.error).length;
  const successCount = results.length - errorCount;

  console.log(`\n${"=".repeat(60)}`);
  console.log("📊 EVALUATION SUMMARY");
  console.log("=".repeat(60));
  console.log(`✅ Successful: ${successCount}/${dataset.length}`);
  console.log(`❌ Errors: ${errorCount}/${dataset.length}`);
  if (scoringFailures.length > 0) {
    console.log(`⚠️  RAGAS scoring failed: ${scoringFailures.length}/${dataset.length} samples`);
  }

  const byStatus = results.reduce<Record<string, number>>((acc, r) => {
    acc[r.verificationStatus] = (acc[r.verificationStatus] ?? 0) + 1;
    return acc;
  }, {});
  console.log(
    `🧭 Verification: ${Object.entries(byStatus)
      .map(([status, n]) => `${status}=${n}`)
      .join(", ")}`,
  );
  console.log(`⏱️  Total time: ${(totalTime / 1000).toFixed(1)}s`);

  // Cache hits report latencyMs 0 — exclude them from the graph-latency average.
  const measured = results.filter((r) => !r.error && r.latencyMs > 0);
  if (measured.length > 0) {
    const avgLatency = measured.reduce((sum, r) => sum + r.latencyMs, 0) / measured.length;
    console.log(
      `⏱️  Avg graph latency per query: ${(avgLatency / 1000).toFixed(2)}s (${measured.length}/${successCount} fresh runs)`,
    );
  }

  console.log("\n📈 Average RAGAS Scores:");
  const metricAvgs: Record<string, { sum: number; count: number; missing: number }> = {};
  for (const result of results) {
    for (const [metric, score] of Object.entries(result.ragasScores)) {
      metricAvgs[metric] ??= { sum: 0, count: 0, missing: 0 };
      if (score === null) {
        metricAvgs[metric].missing++;
        continue;
      }
      metricAvgs[metric].sum += score;
      metricAvgs[metric].count++;
    }
  }

  for (const [metric, { sum, count, missing }] of Object.entries(metricAvgs)) {
    if (count === 0) {
      console.log(`   ❓ ${metric}: no scores (${missing} sample(s) unscored)`);
      continue;
    }
    const avg = sum / count;
    const status =
      avg > RAGAS_CONFIG.scoreThresholds.good
        ? "✅"
        : avg > RAGAS_CONFIG.scoreThresholds.acceptable
          ? "⚠️"
          : "❌";
    const missingNote = missing > 0 ? ` — ⚠️ ${missing} sample(s) unscored` : "";
    console.log(`   ${status} ${metric}: ${avg.toFixed(4)}${missingNote}`);
  }

  const scoredAvgs = Object.entries(metricAvgs).filter(([, v]) => v.count > 0);
  if (scoredAvgs.length === 0) {
    console.log(
      scoringFailures.length > 0
        ? "   ❌ no sample was scored — every RAGAS call failed, so this run has graph outcomes only"
        : "   ❌ no sample was scored",
    );
  } else {
    const overallScore =
      scoredAvgs.reduce((total, [, { sum, count }]) => total + sum / count, 0) / scoredAvgs.length;
    console.log(`\n🎯 Overall Score: ${overallScore.toFixed(4)}`);
  }

  const reportPath = path.join(process.cwd(), "evaluation-report.json");
  await fs.writeFile(reportPath, JSON.stringify(results, null, 2));
  console.log(`\n💾 Full report saved to: ${reportPath}`);

  // Every run failed, or every run that produced an answer got no scores:
  // either way there is nothing to report, so CI must see a non-zero exit.
  const scorable = results.filter((r) => !r.error);
  const allUnscored =
    scorable.length > 0 && scorable.every((r) => Object.keys(r.ragasScores).length === 0);
  if (dataset.length > 0 && (errorCount === results.length || allUnscored)) {
    process.exitCode = 1;
  }

  return results;
}

export { runEvaluation };

// Run when invoked as a script (`yarn eval`). An import (instrumented run) can
// await the exported function and read `globalThis.__expUsage` for cost.
if (/run-evaluation\.[cm]?[jt]s$/.test(process.argv[1] ?? "")) {
  runEvaluation().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
