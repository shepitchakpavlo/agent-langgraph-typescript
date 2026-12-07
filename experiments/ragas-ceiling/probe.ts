#!/usr/bin/env -S npx tsx
/**
 * Ceiling probe: one process = one generator config, N dataset questions.
 *
 *   npx tsx experiments/ragas-ceiling/probe.ts --cell A --limit 6
 *   npx tsx experiments/ragas-ceiling/probe.ts --cell B --model ocg/gpt-5.6-luna --effort high
 *
 * Env is set BEFORE src/ is imported so the per-node ChatOpenAI clients are
 * built once, for this cell only. Never touches .env, src/, the SQLite
 * checkpointer or the eval cache.
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const NODES = ["researchAgent", "researchAssessor", "analystAgent", "writerAgent", "factCheckerAgent"] as const;
const NODE_ENV: Record<(typeof NODES)[number], string> = {
  researchAgent: "RESEARCH_AGENT",
  researchAssessor: "RESEARCH_ASSESSOR",
  analystAgent: "ANALYST_AGENT",
  writerAgent: "WRITER_AGENT",
  factCheckerAgent: "FACT_CHECKER_AGENT",
};

const { values } = parseArgs({
  options: {
    cell: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    limit: { type: "string" },
    offset: { type: "string" },
    out: { type: "string" },
    concurrency: { type: "string" },
    /** gpt-5.6-luna rejects `temperature`; strip it from the request body (experiment-only shim). */
    "strip-temperature": { type: "boolean" },
    "normalize-content": { type: "boolean" },
    /** gpt-5.6* is auto-routed to /v1/responses and yields content blocks; force chat completions. */
    "force-chat": { type: "boolean" },
  },
});

const cell = values.cell ?? "cell";
const offset = Number(values.offset ?? 0);
const limit = Number(values.limit ?? 6);
const concurrency = Number(values.concurrency ?? 3);
const RUN_TIMEOUT_MS = 300_000;

type Usage = { in: number; out: number; reasoning: number; calls: number };
const zero = (): Usage => ({ in: 0, out: 0, reasoning: 0, calls: 0 });

function takeUsage(): Usage {
  const g = globalThis as { __expUsage?: unknown[] };
  const entries = (g.__expUsage ?? []) as Array<{
    usage?: { input_tokens?: number; output_tokens?: number; output_token_details?: { reasoning?: number } } | null;
    tokenUsage?: { promptTokens?: number; completionTokens?: number; completion_tokens?: number } | null;
  }>;
  const t = zero();
  t.calls = entries.length;
  for (const e of entries) {
    if (e.usage) {
      t.in += e.usage.input_tokens ?? 0;
      t.out += e.usage.output_tokens ?? 0;
      t.reasoning += e.usage.output_token_details?.reasoning ?? 0;
    } else if (e.tokenUsage) {
      t.in += e.tokenUsage.promptTokens ?? 0;
      t.out += e.tokenUsage.completionTokens ?? e.tokenUsage.completion_tokens ?? 0;
    }
  }
  g.__expUsage = [];
  return t;
}

const prices = JSON.parse(readFileSync(resolve("experiments/ragas-ceiling/prices.json"), "utf8")).models as Record<
  string,
  { in: number; out: number }
>;
function costOf(t: Usage, model: string): number {
  const p = prices[model];
  if (!p) throw new Error(`no price for ${model}`);
  return (t.in * p.in + t.out * p.out) / 1_000_000;
}

async function main() {
  const model = values.model;
  const effort = values.effort;

  if (values["strip-temperature"] || values["normalize-content"]) {
    const stripTemp = Boolean(values["strip-temperature"]);
    const flatten = Boolean(values["normalize-content"]);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const body = init?.body;
      if (stripTemp && typeof body === "string" && body.includes('"temperature"')) {
        const j = JSON.parse(body) as Record<string, unknown>;
        delete j.temperature;
        init = { ...init, body: JSON.stringify(j) };
      }
      const res = await realFetch(input, init);
      if (!flatten) return res;
      // Content-block arrays break `content.toString()` in the writer (→ "[object
      // Object]"). Flatten to text exactly as a spec-compliant gateway would.
      const text = await res.text();
      try {
        const j = JSON.parse(text) as { choices?: Array<{ message?: { content?: unknown } }> };
        for (const ch of j.choices ?? []) {
          const c = ch.message?.content;
          if (Array.isArray(c)) {
            ch.message!.content = c
              .map((p) => (typeof p === "object" && p && "text" in p ? String((p as { text: unknown }).text) : String(p)))
              .join("");
          }
        }
        return new Response(JSON.stringify(j), { status: res.status, headers: res.headers });
      } catch {
        return new Response(text, { status: res.status, headers: res.headers });
      }
    }) as typeof fetch;
  }

  if (model) {
    for (const node of NODES) {
      process.env[`LLM_MODEL_${NODE_ENV[node]}`] = model;
      if (effort) process.env[`LLM_REASONING_EFFORT_${NODE_ENV[node]}`] = effort;
      else delete process.env[`LLM_REASONING_EFFORT_${NODE_ENV[node]}`];
    }
    process.env.LLM_MODEL = model;
    if (effort) process.env.LLM_REASONING_EFFORT = effort;
    else delete process.env.LLM_REASONING_EFFORT;
  } // no --model: keep the .env per-node mix untouched (baseline cell)
  process.env.EXPERIMENT_MODE = "1";
  process.env.CHECKPOINTER = "memory"; // never write data/checkpoints.sqlite
  process.env.LANGCHAIN_TRACING_V2 = "false";
  process.env.LANGSMITH_TRACING = "false";

  // Per-instance: a prototype patch does not survive the duplicate @langchain/openai
  // module instance that tsx loads for src/. getLlm caches per (node, model, effort),
  // so patching the cached client is enough for the whole run.
  if (values["force-chat"]) {
    const { getLlm } = (await import("../../src/llm")) as typeof import("../../src/llm");
    for (const node of NODES) {
      (getLlm(node) as unknown as { _useResponsesApi: (o: unknown) => boolean })._useResponsesApi = () => false;
    }
  }

  const { app } = (await import("../../src/graph")) as typeof import("../../src/graph");
  const { requireFinalReport } = (await import("../../src/state")) as typeof import("../../src/state");
  const { testDataset } = (await import("../../src/ragas/test-dataset")) as typeof import("../../src/ragas/test-dataset");
  const { HumanMessage } = await import("@langchain/core/messages");
  const { GRAPH_CONFIG } = (await import("../../src/config")) as typeof import("../../src/config");

  const dataset = testDataset.slice(offset, offset + limit);
  const nodeCfg = Object.fromEntries(NODES.map((n) => [n, {
    model: process.env[`LLM_MODEL_${NODE_ENV[n]}`] || process.env.LLM_MODEL,
    effort: process.env[`LLM_REASONING_EFFORT_${NODE_ENV[n]}`] || process.env.LLM_REASONING_EFFORT || null,
  }]));

  const samples: Array<Record<string, unknown>> = [];

  async function runOne(sample: { question?: string; reference?: string }, i: number) {
    const q = sample.question ?? "";
    const base = { index: i, question: q, reference: sample.reference ?? "" };
    (globalThis as { __expUsage?: unknown[] }).__expUsage = [];
    const started = Date.now();
    let timedOut = false;
    try {
      const invoke = app.invoke(
        { messages: [new HumanMessage(q)], userInput: q },
        { configurable: { thread_id: `ceiling-${cell}-${Date.now()}-${i}` }, recursionLimit: GRAPH_CONFIG.recursionLimit }
      );
      const result = await Promise.race([
        invoke,
        new Promise<never>((_, reject) => {
          const t = setTimeout(() => {
            timedOut = true;
            reject(new Error(`timeout > ${RUN_TIMEOUT_MS / 1000}s`));
          }, RUN_TIMEOUT_MS);
          t.unref?.();
        }),
      ]);
      const latencyMs = Date.now() - started;
      const usage = takeUsage();
      const { report, verificationStatus } = requireFinalReport(result as never);
      const context: string[] = (result as { researchData?: string[] }).researchData ?? [];
      const rec = {
        ...base, latencyMs, timedOut, error: null,
        answer: report, answerChars: report.length, context, contextChunks: context.length,
        contextChars: context.reduce((a, c) => a + c.length, 0),
        verificationStatus, usage, costUSD: costOf(usage, model ?? "ocg/deepseek-v4.1-flash"),
        generation: (result as { mode?: string }).mode ?? null,
      };
      console.error(`[${cell}] ${i} ok ${(latencyMs / 1000).toFixed(1)}s in=${usage.in} out=${usage.out} $${rec.costUSD.toFixed(4)} ${verificationStatus}`);
      return rec;
    } catch (e) {
      const usage = takeUsage();
      const latencyMs = Date.now() - started;
      const rec = {
        ...base, latencyMs, timedOut, error: e instanceof Error ? e.message.slice(0, 300) : String(e),
        answer: "", answerChars: 0, context: [], contextChunks: 0, contextChars: 0,
        verificationStatus: "unknown", usage, costUSD: costOf(usage, model ?? "ocg/deepseek-v4.1-flash"), generation: null,
      };
      console.error(`[${cell}] ${i} FAIL ${(latencyMs / 1000).toFixed(1)}s ${rec.error}`);
      return rec;
    }
  }

  const wallStart = Date.now();
  for (let i = 0; i < dataset.length; i += concurrency) {
    const wave = dataset.slice(i, i + concurrency);
    samples.push(...(await Promise.all(wave.map((s, j) => runOne(s, i + j)))));
  }

  const totals = { usage: zero(), costUSD: 0 };
  for (const s of samples) {
    const u = s.usage as Usage;
    totals.usage.in += u.in;
    totals.usage.out += u.out;
    totals.usage.reasoning += u.reasoning;
    totals.usage.calls += u.calls;
    totals.costUSD += s.costUSD as number;
  }

  const doc = {
    cell,
    generator: { model: model ?? "per-node (.env)", effort: effort ?? null, perNode: nodeCfg },
    judge: null,
    offset, limit,
    wallMs: Date.now() - wallStart,
    graphOk: samples.filter((s) => !s.error).length,
    unverifiedWords: samples.filter((s) => s.verificationStatus === "unverified").length,
    totals: { ...totals, costUSD: Number(totals.costUSD.toFixed(4)) },
    samples,
    at: new Date().toISOString(),
  };

  const outPath = resolve(values.out ?? `experiments/ragas-ceiling/runs/${cell}.json`);
  mkdirSync(resolve(outPath, ".."), { recursive: true });
  writeFileSync(outPath, JSON.stringify(doc, null, 2));
  console.error(`wrote ${outPath} — ${doc.graphOk}/${samples.length} ok, $${doc.totals.costUSD}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
