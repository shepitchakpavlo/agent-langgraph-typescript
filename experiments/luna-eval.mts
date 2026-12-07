#!/usr/bin/env -S npx tsx
/**
 * Two-sample RAGAS run with graph token accounting (EXPERIMENT_MODE=1), so the
 * cost of a luna deployment is measured, not guessed. Judge stays on EVAL_MODEL.
 *
 *   npx tsx experiments/luna-eval.mts
 */
process.env.EVAL_CACHE = "0";
process.env.EVAL_OFFSET = "0";
process.env.EVAL_LIMIT = "2";
process.env.EXPERIMENT_MODE = "1";

const PRICE = { in: 0.2, out: 1.2 }; // ocg/gpt-5.6-luna, USD per 1M tokens

(globalThis as { __expUsage?: unknown[] }).__expUsage = [];
const { runEvaluation } = await import("../src/run-evaluation");

const results = await runEvaluation();
const usage = ((globalThis as { __expUsage?: any[] }).__expUsage ?? []);
let tokensIn = 0;
let tokensOut = 0;
for (const entry of usage) {
  tokensIn += entry.usage?.input_tokens ?? entry.tokenUsage?.promptTokens ?? 0;
  tokensOut += entry.usage?.output_tokens ?? entry.tokenUsage?.completionTokens ?? 0;
}

console.log(
  JSON.stringify(
    {
      samples: results.map((r: any) => ({
        question: r.question,
        chars: r.answer.length,
        objectObject: r.answer.includes("[object Object]"),
        verification: r.verificationStatus,
        scores: r.ragasScores,
        error: r.error ?? null,
      })),
      llmCalls: usage.length,
      tokensIn,
      tokensOut,
      graphCostUSD: Number(((tokensIn * PRICE.in + tokensOut * PRICE.out) / 1e6).toFixed(5)),
    },
    null,
    2
  )
);
