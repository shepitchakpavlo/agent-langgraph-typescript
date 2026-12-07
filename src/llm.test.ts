import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NODE_LLM_KEYS, NODE_LLM_ENV, resolveNodeLlm } from "./config";

// llm.ts resolves its endpoint once, at import time; give it a valid (unused) env first.
vi.hoisted(() => {
  process.env.LLM_BASE_URL = "http://127.0.0.1:9/v1";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "global-test-model";
});

import { getLlm } from "./llm";

const GLOBAL_MODEL = "global-test-model";

function stubClean(extra: Record<string, string> = {}) {
  vi.unstubAllEnvs();
  vi.stubEnv("LLM_BASE_URL", "http://127.0.0.1:9/v1");
  vi.stubEnv("LLM_API_KEY", "test-key");
  vi.stubEnv("LLM_MODEL", GLOBAL_MODEL);
  for (const key of ["LLM_REASONING_EFFORT", "LLM_EXTRA_BODY", "EXPERIMENT_MODE"]) {
    vi.stubEnv(key, "");
  }
  for (const node of NODE_LLM_KEYS) {
    vi.stubEnv(NODE_LLM_ENV[node].model, "");
    vi.stubEnv(NODE_LLM_ENV[node].effort, "");
  }
  for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
}

afterEach(() => vi.unstubAllEnvs());

describe("NODE_LLM_ENV", () => {
  beforeEach(() => stubClean());

  it("maps every routable node to its own env keys", () => {
    expect(NODE_LLM_KEYS).toEqual([
      "researchAgent",
      "researchAssessor",
      "analystAgent",
      "writerAgent",
      "factCheckerAgent",
    ]);
    expect(NODE_LLM_ENV).toEqual({
      researchAgent: { model: "LLM_MODEL_RESEARCH_AGENT", effort: "LLM_REASONING_EFFORT_RESEARCH_AGENT" },
      researchAssessor: { model: "LLM_MODEL_RESEARCH_ASSESSOR", effort: "LLM_REASONING_EFFORT_RESEARCH_ASSESSOR" },
      analystAgent: { model: "LLM_MODEL_ANALYST_AGENT", effort: "LLM_REASONING_EFFORT_ANALYST_AGENT" },
      writerAgent: { model: "LLM_MODEL_WRITER_AGENT", effort: "LLM_REASONING_EFFORT_WRITER_AGENT" },
      factCheckerAgent: { model: "LLM_MODEL_FACT_CHECKER_AGENT", effort: "LLM_REASONING_EFFORT_FACT_CHECKER_AGENT" },
    });
  });
});

describe("resolveNodeLlm", () => {
  beforeEach(() => stubClean());

  it("falls back to the global model and effort", () => {
    vi.stubEnv("LLM_REASONING_EFFORT", "high");
    expect(resolveNodeLlm("writerAgent")).toEqual({ model: GLOBAL_MODEL, effort: "high" });
  });

  it("lets per-node overrides beat the global pair", () => {
    vi.stubEnv("LLM_REASONING_EFFORT", "high");
    vi.stubEnv("LLM_MODEL_WRITER_AGENT", "writer-model");
    vi.stubEnv("LLM_REASONING_EFFORT_WRITER_AGENT", "low");
    expect(resolveNodeLlm("writerAgent")).toEqual({ model: "writer-model", effort: "low" });
  });

  it("resolves from a per-node model even without LLM_MODEL", () => {
    vi.stubEnv("LLM_MODEL", "");
    vi.stubEnv("LLM_MODEL_ANALYST_AGENT", "analyst-model");
    expect(resolveNodeLlm("analystAgent")).toEqual({ model: "analyst-model", effort: undefined });
  });

  it("throws a setup hint when no model is configured", () => {
    vi.stubEnv("LLM_MODEL", "");
    expect(() => resolveNodeLlm("factCheckerAgent")).toThrow(/LLM_MODEL_FACT_CHECKER_AGENT/);
    expect(() => resolveNodeLlm("factCheckerAgent")).toThrow(/\.env\.example/);
  });
});

describe("getLlm", () => {
  beforeEach(() => stubClean());

  it("reuses one client per node and model, distinct across nodes", () => {
    vi.stubEnv("LLM_MODEL_WRITER_AGENT", "cache-model");
    vi.stubEnv("LLM_MODEL_ANALYST_AGENT", "cache-model");
    const writer = getLlm("writerAgent");
    expect(getLlm("writerAgent")).toBe(writer);
    expect(getLlm("analystAgent")).not.toBe(writer);
    expect((writer as any).model).toBe("cache-model");
  });

  it("builds a new client when the effort changes", () => {
    vi.stubEnv("LLM_MODEL_RESEARCH_AGENT", "effort-model");
    const noEffort = getLlm("researchAgent");
    vi.stubEnv("LLM_REASONING_EFFORT_RESEARCH_AGENT", "low");
    const withEffort = getLlm("researchAgent");
    expect(withEffort).not.toBe(noEffort);
    expect((noEffort as any).modelKwargs).toEqual({});
    expect((withEffort as any).modelKwargs).toEqual({ reasoning_effort: "low" });
  });

  it("omits reasoning_effort when no effort is set anywhere", () => {
    vi.stubEnv("LLM_MODEL_FACT_CHECKER_AGENT", "no-effort-model");
    expect((getLlm("factCheckerAgent") as any).modelKwargs).toEqual({});
  });

  it("throws on malformed LLM_EXTRA_BODY", () => {
    vi.stubEnv("LLM_MODEL_RESEARCH_ASSESSOR", "bad-json-model");
    vi.stubEnv("LLM_EXTRA_BODY", "{not json");
    expect(() => getLlm("researchAssessor")).toThrow(SyntaxError);
  });
});
