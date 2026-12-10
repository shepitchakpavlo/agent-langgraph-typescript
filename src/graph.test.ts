/**
 * Smoke test of the compiled graph: real StateGraph, real edges, fake models.
 *
 * Everything that would touch the outside world is mocked — `./llm` (no
 * provider call), the four tools (no Tavily, no LanceDB) — and the checkpointer
 * is memory-only, so the run never writes data/checkpoints.sqlite.
 *
 * What it proves: the graph compiles with every name in `NODES`, a full invoke
 * terminates with a non-empty report, and the step count stays bounded.
 */

import { HumanMessage } from "@langchain/core/messages";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app, workflow } from "./graph";
import { NODES } from "./state";

// vi.hoisted runs before any import, so ./graph sees memory-only persistence
// when buildCheckpointer() reads it at module load.
vi.hoisted(() => {
  process.env.CHECKPOINTER = "memory";
});

const h = vi.hoisted(() => {
  const fakeTool = (name: string) => ({
    name,
    description: `fake ${name}`,
    invoke: async () => `${name}: smoke-test result`,
  });
  return {
    assessorMode: "direct" as "direct" | "full",
    researchCalls: 0,
    thread: 0,
    // Queued fact-checker verdicts; exhausted queue = all clean.
    factCheckResults: [] as unknown[],
    // Node invocation order, for "what ran after what" assertions.
    calls: [] as string[],
    fakeTool,
  };
});

vi.mock("./tools/webSearch", () => ({ webSearch: h.fakeTool("web_search") }));
vi.mock("./tools/queryMemory", () => ({ queryMemoryTool: h.fakeTool("query_memory") }));
vi.mock("./tools/saveMemory", () => ({ saveMemoryTool: h.fakeTool("save_to_memory") }));
vi.mock("./tools/ragasEvaluation", () => ({ evaluateRAGTool: h.fakeTool("ragas_evaluation") }));

vi.mock("./llm", async () => {
  const { AIMessage } = await import("@langchain/core/messages");

  const structured: Record<string, () => unknown> = {
    researchAssessor: () => ({ mode: h.assessorMode, reasoning: "smoke test" }),
    analystAgent: () => ({
      title: "Smoke summary",
      mainInsights: ["insight"],
      conclusions: "concluded",
    }),
    factCheckerAgent: () => h.factCheckResults.shift() ?? { verified: true, failedClaims: [] },
  };

  const clients = new Map<string, unknown>();
  const make = (node: string): any => {
    const client: any = {
      bindTools: () => client,
      withStructuredOutput: () => ({
        invoke: async () => {
          h.calls.push(node);
          return structured[node]?.() ?? {};
        },
      }),
      invoke: async () => {
        h.calls.push(node);
        // One tool round for the researcher so researchData gets populated.
        if (node === NODES.RESEARCHER && ++h.researchCalls === 1) {
          return new AIMessage({
            content: "",
            tool_calls: [{ name: "web_search", args: { query: "smoke" }, id: "call_1" }],
          });
        }
        return new AIMessage(`fake output from ${node}`);
      },
    };
    return client;
  };

  return {
    getLlm: (node: string) => {
      if (!clients.has(node)) clients.set(node, make(node));
      return clients.get(node);
    },
    llm: make("default"),
  };
});

beforeEach(() => {
  h.assessorMode = "direct";
  h.researchCalls = 0;
  h.thread += 1;
  h.factCheckResults = [];
  h.calls = [];
});

// A fresh thread per run: a shared one would carry the previous test's state.
// recursionLimit 50 is the project default; the smoke tests bound the work with
// the message-count assertion instead.
const invoke = (question: string) =>
  app.invoke(
    { messages: [new HumanMessage(question)], userInput: question },
    { configurable: { thread_id: `test-${h.thread}` }, recursionLimit: 50 },
  );

describe("compiled graph smoke test", () => {
  it("compiles with exactly the nodes declared in state.ts", () => {
    expect(workflow).toBeDefined();
    const names = Object.keys(app.getGraph().nodes);
    for (const node of Object.values(NODES)) expect(names).toContain(node);
    for (const name of names) {
      if (name.startsWith("__")) continue; // __start__ / __end__
      expect(Object.values(NODES) as string[]).toContain(name);
    }
  });

  it("runs the direct path and returns a non-empty report", async () => {
    const result = await invoke("What is a checkpointer?");

    expect(result.finalReport?.trim().length ?? 0).toBeGreaterThan(0);
    expect(result.verificationStatus).toBe("skipped");
    expect(result.messages.length).toBeLessThanOrEqual(20); // step bound proxy
  });

  it("runs the full path through analyst and fact-checker within the step bound", async () => {
    h.assessorMode = "full";
    const result = await invoke("Compare checkpointers and reducers.");

    expect(result.synthesis?.title).toBe("Smoke summary");
    expect(result.finalReport?.trim().length ?? 0).toBeGreaterThan(0);
    expect(result.verificationStatus).toBe("verified");
    expect(result.messages.length).toBeLessThanOrEqual(20);
  });

  it("re-checks a corrected report instead of re-writing it until the cap", async () => {
    h.assessorMode = "full";
    h.factCheckResults = [
      {
        verified: false,
        failedClaims: [{ claim: "wrong", status: "failed", correction: "right" }],
      },
      { verified: true, failedClaims: [] },
    ];

    const result = await invoke("Compare checkpointers and reducers.");

    expect(result.verificationStatus).toBe("verified");
    // One rewrite after the first verdict, then a fresh check that passed.
    expect(h.calls.filter((node) => node === NODES.WRITER)).toHaveLength(2);
  });

  it("sends missing-data failures back to research and rewrites the report", async () => {
    h.assessorMode = "full";
    h.factCheckResults = [
      {
        verified: false,
        failedClaims: [{ claim: "gap", status: "unverifiable", correction: "no source" }],
      },
      { verified: true, failedClaims: [] },
    ];

    const result = await invoke("Compare checkpointers and reducers.");

    expect(result.verificationStatus).toBe("verified");
    const first = (node: string, nth: number) =>
      h.calls.map((name, i) => (name === node ? i : -1)).filter((i) => i >= 0)[nth];
    // A second research round ran, and the report was rewritten after it — the
    // cleared report is what makes the writer, not the finish node, run next.
    expect(first(NODES.RESEARCHER, 1)).toBeGreaterThan(-1);
    expect(first(NODES.WRITER, 1)).toBeGreaterThan(first(NODES.RESEARCHER, 1));
  });
});
