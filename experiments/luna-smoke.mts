#!/usr/bin/env -S npx tsx
/**
 * One real graph run on testDataset[2] with whatever .env routes to — proof
 * that the configured transport + temperature actually produce a report.
 *
 *   npx tsx experiments/luna-smoke.ts
 */
process.env.EXPERIMENT_MODE = "1";

const { app } = await import("../src/graph");
const { testDataset } = await import("../src/ragas/test-dataset");
const { HumanMessage } = await import("@langchain/core/messages");
const { requireFinalReport } = await import("../src/state");

const PRICE = { in: 0.2, out: 1.2 }; // ocg/gpt-5.6-luna, USD per 1M tokens
const question = testDataset[2].question;

(globalThis as { __expUsage?: unknown[] }).__expUsage = [];

const startedAt = Date.now();
const result = await app.invoke(
  { messages: [new HumanMessage(question)], userInput: question },
  { configurable: { thread_id: `luna-smoke-${Date.now()}` }, recursionLimit: 50 }
);
const wallMs = Date.now() - startedAt;

const usage = ((globalThis as { __expUsage?: any[] }).__expUsage ?? []);
let tokensIn = 0;
let tokensOut = 0;
for (const entry of usage) {
  tokensIn += entry.usage?.input_tokens ?? entry.tokenUsage?.promptTokens ?? 0;
  tokensOut += entry.usage?.output_tokens ?? entry.tokenUsage?.completionTokens ?? 0;
}

const { report, verificationStatus } = requireFinalReport(result);
const objectObject = report.includes("[object Object]");
const costUSD = (tokensIn * PRICE.in + tokensOut * PRICE.out) / 1e6;

console.log(
  JSON.stringify(
    {
      ok: report.length > 0 && !objectObject,
      question,
      reportChars: report.length,
      objectObject,
      verificationStatus,
      head: report.slice(0, 160),
      llmCalls: usage.length,
      nodes: Object.fromEntries(
        Object.entries(
          usage.reduce<Record<string, number>>((acc, e) => {
            const node = e.node ?? "unknown";
            acc[node] = (acc[node] ?? 0) + 1;
            return acc;
          }, {})
        )
      ),
      tokensIn,
      tokensOut,
      costUSD: Number(costUSD.toFixed(5)),
      wallMs,
    },
    null,
    2
  )
);
