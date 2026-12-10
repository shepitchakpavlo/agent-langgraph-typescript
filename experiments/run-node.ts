#!/usr/bin/env -S npx tsx
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
/**
 * One process = one (node, model, effort) cell.
 *
 *   npx tsx experiments/run-node.ts --node writer \
 *     --fixture experiments/fixtures/writer.json \
 *     --model ocg/deepseek-v4.1-flash --effort high \
 *     --out experiments/runs/writer-flash-high.jsonl --limit 6
 *
 * Environment is set BEFORE the node module is imported, so the ChatOpenAI
 * singleton in src/llm.ts is built once, for this cell only.
 */
import { parseArgs } from "node:util";
import type { BaseMessage } from "@langchain/core/messages";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { AgentState } from "../src/state";

const NODES = {
  writer: ["../src/nodes/writerAgent", "writerAgent"],
  analyst: ["../src/nodes/analystAgent", "analystAgent"],
  assessor: ["../src/nodes/researchAssessor", "researchAssessor"],
  factChecker: ["../src/nodes/factCheckerAgent", "factCheckerAgent"],
  researchAgent: ["../src/nodes/researchAgent", "researchAgent"],
} as const;
type NodeKey = keyof typeof NODES;

const { values } = parseArgs({
  options: {
    node: { type: "string" },
    fixture: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    out: { type: "string" },
    limit: { type: "string" },
  },
});

const node = values.node as NodeKey | undefined;
if (!node || !(node in NODES))
  throw new Error(`--node must be one of ${Object.keys(NODES).join("|")}`);
if (!values.fixture) throw new Error("--fixture is required");
if (!values.model) throw new Error("--model is required");

const effort =
  values.effort && !["off", "none", ""].includes(values.effort) ? values.effort : undefined;
const limit = values.limit ? Number(values.limit) : Infinity;
const modelTag = values.model.replace(/[^\w.]+/g, "-");
const runId = `${node}-${modelTag}-${effort ?? "default"}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
const outPath = resolve(values.out ?? `experiments/runs/${runId}.jsonl`);
const fixturePath = resolve(values.fixture);

type UsageTotals = { in: number; out: number; reasoning: number; cached: number; calls: number };

function takeUsage(): UsageTotals {
  const g = globalThis as { __expUsage?: unknown[] };
  const entries = (g.__expUsage ?? []) as Array<{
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
  }>;
  const t: UsageTotals = { in: 0, out: 0, reasoning: 0, cached: 0, calls: entries.length };
  for (const e of entries) {
    const u = e.usage;
    if (u) {
      t.in += u.input_tokens ?? 0;
      t.out += u.output_tokens ?? 0;
      t.cached += u.input_token_details?.cache_read ?? 0;
      t.reasoning += u.output_token_details?.reasoning ?? 0;
    } else if (e.tokenUsage) {
      t.in += e.tokenUsage.promptTokens ?? 0;
      t.out += e.tokenUsage.completionTokens ?? e.tokenUsage.completion_tokens ?? 0;
    }
  }
  g.__expUsage = [];
  return t;
}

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

function costOf(t: UsageTotals, p: Price, multiplier = 1): number {
  // spec: input*priceIn + (output + reasoning)*priceOut
  const nonReasoningOut = Math.max(0, t.out - t.reasoning);
  return ((t.in * p.in + (nonReasoningOut + t.reasoning) * p.out) / 1_000_000) * multiplier;
}

function extractOutput(key: NodeKey, result: Record<string, unknown>) {
  if (key === "writer") return result.finalReport;
  if (key === "analyst") return result.synthesis;
  if (key === "factChecker")
    return {
      verificationStatus: result.verificationStatus,
      factCheckReport: result.factCheckReport,
    };
  if (key === "researchAgent") {
    // Only the generated tool calls matter: the node never executes them.
    const msgs = (result.messages ?? []) as Array<{
      type?: string;
      _getType?: () => string;
      tool_calls?: unknown;
      content?: unknown;
    }>;
    const ai = [...msgs].reverse().find((m) => (m._getType?.() ?? m.type) === "ai");
    return { toolCalls: ai?.tool_calls ?? [], content: ai?.content ?? "" };
  }
  return { mode: result.mode, verificationStatus: result.verificationStatus };
}

/** Fixture `messages` → real LangChain messages, so tool-history scenarios replay. */
function toMessages(spec: unknown): BaseMessage[] {
  return (Array.isArray(spec) ? spec : []).map((m, i) => {
    const msg = m as {
      type?: string;
      content?: string;
      tool_calls?: Array<{ name: string; args?: Record<string, unknown>; id?: string }>;
    };
    if (msg.type === "tool")
      return new ToolMessage({ content: msg.content ?? "", tool_call_id: `call_${i}` });
    if (msg.type === "ai")
      return new AIMessage({
        content: msg.content ?? "",
        tool_calls: (msg.tool_calls ?? []).map((tc, j) => ({
          name: tc.name,
          args: tc.args ?? {},
          id: tc.id ?? `call_${i}_${j}`,
        })),
      });
    return new HumanMessage(msg.content ?? "");
  });
}

async function main() {
  // ── env BEFORE the singleton is built ──────────────────────────────────────
  process.env.LLM_MODEL = values.model;
  // Per-node overrides (.env) outrank LLM_MODEL; a cell must control every node.
  for (const key of Object.keys(process.env))
    if (/^LLM_(MODEL|REASONING_EFFORT)_/.test(key)) delete process.env[key];
  if (effort) process.env.LLM_REASONING_EFFORT = effort;
  else delete process.env.LLM_REASONING_EFFORT;
  process.env.EXPERIMENT_MODE = "1";

  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    node: string;
    cases: Array<Record<string, unknown> & { id: string; question: string }>;
  };
  if (fixture.node !== node) throw new Error(`fixture is for ${fixture.node}, --node is ${node}`);

  const price = loadPrice(values.model!);
  const [modulePath, exportName] = NODES[node!];
  const mod = (await import(modulePath)) as Record<
    string,
    (s: AgentState) => Promise<Record<string, unknown>>
  >;
  const run = mod[exportName];
  if (typeof run !== "function") throw new Error(`${modulePath} has no ${exportName}`);

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, ""); // a re-run of the same path starts clean

  const cases = fixture.cases.slice(0, Number.isFinite(limit) ? limit : undefined);
  let failures = 0;

  for (const c of cases) {
    const state = {
      messages: toMessages(c.messages),
      researchData: (c.researchData as string[] | undefined) ?? [],
      synthesis: c.synthesis,
      finalReport: c.finalReport,
      userInput: c.question,
      verificationStatus: "pending",
      writerAttempts: 0,
      researcherAttempts: 0,
      maxAttempts: 3,
    } as unknown as AgentState;

    (globalThis as { __expUsage?: unknown[] }).__expUsage = [];
    const startedAt = Date.now();
    let ok = true;
    let error: string | null = null;
    let output: unknown = null;

    try {
      output = extractOutput(node!, await run(state));
      if (node === "writer" && (typeof output !== "string" || !output.trim())) {
        throw new Error("writer returned an empty finalReport");
      }
      if (node === "factChecker") {
        const status = (output as { verificationStatus?: string }).verificationStatus;
        if (status !== "verified" && status !== "failed")
          throw new Error(`factChecker returned status ${status}`);
      }
    } catch (e) {
      ok = false;
      error = e instanceof Error ? e.message : String(e);
      failures++;
    }

    const wallMs = Date.now() - startedAt;
    const usage = takeUsage();

    appendFileSync(
      outPath,
      `${JSON.stringify({
        runId,
        node,
        model: values.model,
        effort: effort ?? "default",
        fixture: fixturePath,
        caseId: c.id,
        ok,
        error,
        wallMs,
        usage,
        costUSD: costOf(usage, price),
        costPeakUSD: costOf(usage, price, price.peakMultiplier ?? 1),
        output,
        at: new Date().toISOString(),
      })}\n`,
    );
    console.error(
      `[${c.id}] ${ok ? "ok" : "FAIL"} ${wallMs}ms out=${usage.out} cost=$${costOf(usage, price).toFixed(6)}`,
    );
  }

  console.error(`${outPath} — ${cases.length} cases, ${failures} failed`);
  if (failures === cases.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
