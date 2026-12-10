#!/usr/bin/env -S npx tsx
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
/**
 * Full-graph probe: one real `app.stream` run per (model, effort) config on
 * testDataset[2] (ReAct), recording per-node LLM calls, tokens and wall time.
 *
 *   npx tsx experiments/graph-probe.ts              # driver: 3 fresh child processes
 *   npx tsx experiments/graph-probe.ts --config b   # one config, in this process
 *
 * One process = one config: the driver sets LLM_MODEL / LLM_REASONING_EFFORT
 * before the child imports src/graph.ts, so the ChatOpenAI singleton is built
 * once for that config. Budget cap $1.00, per-run abort 8 min.
 */
import { parseArgs } from "node:util";
import { testDataset } from "../src/ragas/test-dataset";

const CONFIGS = {
  a: {
    model: "ocg/deepseek-v4.1-flash",
    effort: "high",
    label: "deepseek-v4.1-flash / high (current default)",
  },
  b: { model: "ocg/mimo-v2.6-flash", effort: "low", label: "mimo-v2.6-flash / low" },
  c: { model: "ocg/glm-5.3-flash", effort: "minimal", label: "glm-5.3-flash / minimal" },
} as const;
type ConfigId = keyof typeof CONFIGS;

const CAP_USD = 1.0;
const RUN_TIMEOUT_MS = 8 * 60_000;
const OUT_DIR = resolve("experiments/results/graph");

type Price = { in: number; out: number; peakMultiplier?: number };
function loadPrice(model: string): Price {
  const file = JSON.parse(readFileSync(resolve("experiments/prices.json"), "utf8")) as {
    models: Record<string, Price & { aliases?: string[]; providerModel?: string }>;
  };
  const direct = file.models[model];
  if (direct) return direct;
  const bare = model.replace(/^[^/]+\//, "");
  for (const entry of Object.values(file.models)) {
    if (entry.providerModel === bare || entry.aliases?.includes(bare)) return entry;
  }
  throw new Error(`no price for ${model} in experiments/prices.json`);
}

type UsageEntry = {
  node?: string | null;
  ms?: number | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_token_details?: { cache_read?: number };
    output_token_details?: { reasoning?: number };
  } | null;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    completion_tokens?: number;
  } | null;
};

type NodeBucket = {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  reasoning: number;
  cached: number;
  llmMs: number;
  wallMs: number;
};

function emptyBucket(): NodeBucket {
  return { calls: 0, tokensIn: 0, tokensOut: 0, reasoning: 0, cached: 0, llmMs: 0, wallMs: 0 };
}

async function runConfig(id: ConfigId) {
  const cfg = CONFIGS[id];
  const question = testDataset[2].question;
  const price = loadPrice(cfg.model);

  process.env.LLM_MODEL = cfg.model;
  // Per-node overrides (.env) outrank LLM_MODEL; a probe config must control every node.
  for (const key of Object.keys(process.env))
    if (/^LLM_(MODEL|REASONING_EFFORT)_/.test(key)) delete process.env[key];
  if (cfg.effort) process.env.LLM_REASONING_EFFORT = cfg.effort;
  else delete process.env.LLM_REASONING_EFFORT;
  process.env.EXPERIMENT_MODE = "1";
  process.env.CHECKPOINT_DB_PATH ??= resolve(OUT_DIR, "checkpoints.sqlite");
  delete process.env.CHECKPOINTER;

  const { app } = await import("../src/graph");
  const { HumanMessage } = await import("@langchain/core/messages");

  (globalThis as { __expUsage?: unknown[] }).__expUsage = [];

  const threadId = `graph-probe-${id}-${Date.now()}`;
  const startedAt = Date.now();
  const sequence: string[] = [];
  const nodeInvocations: Record<string, number> = {};
  const buckets: Record<string, NodeBucket> = {};
  const toolErrors: string[] = [];
  let merged: Record<string, any> = {};
  let lastAt = startedAt;
  let error: string | null = null;

  try {
    const stream = await app.stream(
      { messages: [new HumanMessage(question)], userInput: question },
      { configurable: { thread_id: threadId }, recursionLimit: 50, streamMode: "updates" },
    );
    for await (const chunk of stream as AsyncIterable<Record<string, any>>) {
      const now = Date.now();
      for (const [node, update] of Object.entries(chunk ?? {})) {
        sequence.push(node);
        nodeInvocations[node] = (nodeInvocations[node] ?? 0) + 1;
        buckets[node] ??= emptyBucket();
        const b = buckets[node];
        b.wallMs += now - lastAt;
        lastAt = now;
        if (update && typeof update === "object") merged = { ...merged, ...update };
        if (node === "tools" && Array.isArray(update?.messages)) {
          for (const m of update.messages) {
            const content = String(m?.content ?? "");
            const looksJsonError =
              content.trimStart().startsWith("{") && /"error"\s*:/.test(content);
            if (looksJsonError || content.startsWith("An error occurred")) {
              toolErrors.push(content.slice(0, 300));
            }
          }
        }
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const wallMs = Date.now() - startedAt;
  const usage = ((globalThis as { __expUsage?: unknown[] }).__expUsage ?? []) as UsageEntry[];
  let tokensIn = 0,
    tokensOut = 0,
    reasoning = 0,
    cached = 0;
  for (const entry of usage) {
    const node = entry.node ?? "unknown";
    buckets[node] ??= emptyBucket();
    const b = buckets[node];
    b.calls += 1;
    b.llmMs += entry.ms ?? 0;
    const u = entry.usage;
    const tin = u?.input_tokens ?? entry.tokenUsage?.promptTokens ?? 0;
    const tout =
      u?.output_tokens ??
      entry.tokenUsage?.completionTokens ??
      entry.tokenUsage?.completion_tokens ??
      0;
    const r = u?.output_token_details?.reasoning ?? 0;
    const c = u?.input_token_details?.cache_read ?? 0;
    b.tokensIn += tin;
    b.tokensOut += tout;
    b.reasoning += r;
    b.cached += c;
    tokensIn += tin;
    tokensOut += tout;
    reasoning += r;
    cached += c;
  }

  const nodes = Object.fromEntries(
    Object.entries(buckets).map(([node, b]) => [
      node,
      { ...b, costUSD: (b.tokensIn * price.in + b.tokensOut * price.out) / 1e6 },
    ]),
  );
  const costUSD = (tokensIn * price.in + tokensOut * price.out) / 1e6;
  const report = typeof merged.finalReport === "string" ? merged.finalReport : "";

  return {
    config: id,
    label: cfg.label,
    model: cfg.model,
    effort: cfg.effort,
    question,
    questionIndex: 2,
    threadId,
    ok: error === null && report.length > 0,
    error,
    wallMs,
    sequence,
    nodeInvocations,
    nodes,
    llmCalls: usage.length,
    tokensIn,
    tokensOut,
    reasoning,
    cached,
    costUSD,
    verificationStatus: merged.verificationStatus ?? null,
    mode: merged.mode ?? null,
    reportLength: report.length,
    toolErrors,
    at: new Date().toISOString(),
  };
}

function runChild(id: ConfigId): Promise<any> {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    const child = spawn(
      resolve("node_modules/.bin/tsx"),
      ["experiments/graph-probe.ts", "--config", id],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => {
      err += d;
      process.stderr.write(d);
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolvePromise({
        config: id,
        ok: false,
        aborted: true,
        error: `aborted after ${Math.round(RUN_TIMEOUT_MS / 1000)}s`,
        wallMs: Date.now() - started,
        costUSD: 0,
      });
    }, RUN_TIMEOUT_MS);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const line = out
        .split("\n")
        .reverse()
        .find((l) => l.startsWith("__RESULT__"));
      if (line) {
        try {
          resolvePromise(JSON.parse(line.slice("__RESULT__".length)));
          return;
        } catch {
          /* fall through */
        }
      }
      resolvePromise({
        config: id,
        ok: false,
        aborted: signal === "SIGKILL",
        error: `child exited ${code ?? signal}${err ? `: ${err.slice(-500)}` : ""}`,
        wallMs: Date.now() - started,
        costUSD: 0,
      });
    });
  });
}

async function main() {
  const { values } = parseArgs({ options: { config: { type: "string" } } });
  mkdirSync(OUT_DIR, { recursive: true });

  if (values.config) {
    const id = values.config as ConfigId;
    if (!(id in CONFIGS))
      throw new Error(`--config must be one of ${Object.keys(CONFIGS).join("|")}`);
    const result = await runConfig(id);
    console.log(`__RESULT__${JSON.stringify(result)}`);
    return;
  }

  const runs: any[] = [];
  let totalCostUSD = 0;
  for (const id of Object.keys(CONFIGS) as ConfigId[]) {
    if (totalCostUSD >= CAP_USD) {
      runs.push({
        config: id,
        ok: false,
        skipped: true,
        error: `budget cap $${CAP_USD} reached`,
        costUSD: 0,
      });
      continue;
    }
    let result = await runChild(id);
    if (!result.ok && !result.aborted) {
      // mimo occasionally returns a null structured-output payload; one retry
      // keeps the cell measurable without hiding the first failure.
      const firstError = result.error;
      result = { ...(await runChild(id)), attempts: 2, firstError };
    }
    runs.push(result);
    totalCostUSD += result.costUSD ?? 0;
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    question: testDataset[2].question,
    questionIndex: 2,
    capUSD: CAP_USD,
    totalCostUSD,
    runs,
  };
  writeFileSync(resolve(OUT_DIR, "runs.json"), JSON.stringify(payload, null, 2));
  console.log(JSON.stringify(payload, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
