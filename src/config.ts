/**
 * Central configuration for the application
 *
 * Provider-agnostic by design: every endpoint, key and model id comes from the
 * environment (see .env.example), so this project runs unchanged against any
 * OpenAI-compatible API — a local gateway, OpenRouter, OpenAI, vLLM, Ollama…
 */

import "dotenv/config";

/** An OpenAI-compatible endpoint (chat or embeddings). */
export interface EndpointConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

// Model configuration. The ids are whatever your provider calls them.
export const MODEL_CONFIG = {
  // Default model for the production agent (needs tool calling + structured output)
  DEFAULT_MODEL: process.env.LLM_MODEL || "",

  // Alternative model for comparisons (e.g., model_comparison experiments)
  COMPARISON_MODEL: process.env.COMPARISON_MODEL || process.env.LLM_MODEL || "",

  // Model acting as LLM judge for RAGAS
  EVALUATION_MODEL: process.env.EVAL_MODEL || process.env.LLM_MODEL || "",

  // Default metrics for RAGAS evaluation
  DEFAULT_METRICS: [
    "faithfulness",
    "answer_relevancy",
    "context_precision",
    "context_recall",
  ] as const,

  // Default temperature for agent
  DEFAULT_TEMPERATURE: 0,
} as const;

function missingEnv(name: string): Error {
  return new Error(
    `${name} is not set. Copy .env.example to .env and point LLM_BASE_URL / LLM_API_KEY / LLM_MODEL / EMBEDDINGS_MODEL at any OpenAI-compatible provider.`,
  );
}

/** Reads a required env var; throws a setup hint when absent. */
function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw missingEnv(name);
  return value;
}

function optional(name: string, fallback: () => string): string {
  return process.env[name]?.trim() || fallback();
}

/** A node routes to its own model/effort/temperature through these env keys. */
export const NODE_LLM_KEYS = [
  "researchAgent",
  "researchAssessor",
  "analystAgent",
  "writerAgent",
  "factCheckerAgent",
] as const;

export type LlmNode = (typeof NODE_LLM_KEYS)[number];

/** `omit` sends no temperature at all (some models reject it with a 400). */
export type Temperature = number | "omit";

/**
 * node -> override env keys. Unset keys fall back to LLM_MODEL /
 * LLM_REASONING_EFFORT / LLM_TEMPERATURE.
 */
export const NODE_LLM_ENV: Record<LlmNode, { model: string; effort: string; temperature: string }> =
  {
    researchAgent: {
      model: "LLM_MODEL_RESEARCH_AGENT",
      effort: "LLM_REASONING_EFFORT_RESEARCH_AGENT",
      temperature: "LLM_TEMPERATURE_RESEARCH_AGENT",
    },
    researchAssessor: {
      model: "LLM_MODEL_RESEARCH_ASSESSOR",
      effort: "LLM_REASONING_EFFORT_RESEARCH_ASSESSOR",
      temperature: "LLM_TEMPERATURE_RESEARCH_ASSESSOR",
    },
    analystAgent: {
      model: "LLM_MODEL_ANALYST_AGENT",
      effort: "LLM_REASONING_EFFORT_ANALYST_AGENT",
      temperature: "LLM_TEMPERATURE_ANALYST_AGENT",
    },
    writerAgent: {
      model: "LLM_MODEL_WRITER_AGENT",
      effort: "LLM_REASONING_EFFORT_WRITER_AGENT",
      temperature: "LLM_TEMPERATURE_WRITER_AGENT",
    },
    factCheckerAgent: {
      model: "LLM_MODEL_FACT_CHECKER_AGENT",
      effort: "LLM_REASONING_EFFORT_FACT_CHECKER_AGENT",
      temperature: "LLM_TEMPERATURE_FACT_CHECKER_AGENT",
    },
  };

export interface NodeLlmConfig {
  model: string;
  /** Undefined when neither the per-node nor the global effort is set. */
  effort?: string;
  temperature: Temperature;
}

/** `omit` passes through; anything else must parse as a finite number. */
function parseTemperature(raw: string | undefined, source: string): Temperature {
  const value = raw?.trim();
  if (!value) return MODEL_CONFIG.DEFAULT_TEMPERATURE;
  if (value.toLowerCase() === "omit") return "omit";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${source} must be a number or 'omit' (got "${value}"). See .env.example.`);
  }
  return parsed;
}

/** Global `LLM_TEMPERATURE` — used by the legacy single client. */
export function resolveTemperature(): Temperature {
  return parseTemperature(process.env.LLM_TEMPERATURE, "LLM_TEMPERATURE");
}

/**
 * Model/effort/temperature for one node: per-node env beats the global pair.
 * Resolved at call time, never at import, so tests can stub env per case.
 */
export function resolveNodeLlm(node: LlmNode): NodeLlmConfig {
  const keys = NODE_LLM_ENV[node];
  const model = process.env[keys.model]?.trim() || process.env.LLM_MODEL?.trim();
  if (!model) throw missingEnv(`${keys.model} (or the LLM_MODEL fallback)`);
  const effort = process.env[keys.effort]?.trim() || process.env.LLM_REASONING_EFFORT?.trim();
  const temperature = parseTemperature(
    process.env[keys.temperature]?.trim() || process.env.LLM_TEMPERATURE,
    keys.temperature,
  );
  return { model, effort: effort || undefined, temperature };
}

/**
 * Resolved lazily (never at import) so unit tests and tooling that only need
 * MODEL_CONFIG / RAGAS_CONFIG work without a configured provider.
 */
export function getLlmConfig(): EndpointConfig {
  return {
    baseUrl: required("LLM_BASE_URL"),
    apiKey: required("LLM_API_KEY"),
    model: MODEL_CONFIG.DEFAULT_MODEL || required("LLM_MODEL"),
  };
}

/** Judge endpoint for RAGAS — defaults to the agent endpoint. */
export function getEvaluationConfig(): EndpointConfig {
  return {
    baseUrl: optional("EVAL_BASE_URL", () => required("LLM_BASE_URL")),
    apiKey: optional("EVAL_API_KEY", () => required("LLM_API_KEY")),
    model: MODEL_CONFIG.EVALUATION_MODEL || required("LLM_MODEL"),
  };
}

/** Embeddings endpoint — defaults to the agent endpoint and key (one provider serves all). */
export function getEmbeddingsConfig(): EndpointConfig {
  return {
    baseUrl: optional("EMBEDDINGS_BASE_URL", () => required("LLM_BASE_URL")),
    apiKey: optional("EMBEDDINGS_API_KEY", () => required("LLM_API_KEY")),
    model: required("EMBEDDINGS_MODEL"),
  };
}

// RAGAS evaluation configuration (endpoints come from getEvaluationConfig/getEmbeddingsConfig)
export const RAGAS_CONFIG = {
  model: MODEL_CONFIG.EVALUATION_MODEL,
  defaultMetrics: MODEL_CONFIG.DEFAULT_METRICS,
  timeout: 180, // per-operation seconds; long reports + a slow judge exceed 120s in the tail
  concurrencyLimit: 5, // Max parallel evaluations
  scoreThresholds: {
    good: 0.7,
    acceptable: 0.5,
  },
} as const;

// Per-run graph limits. Not RAGAS-specific: pass as `config.recursionLimit` on invoke.
export const GRAPH_CONFIG = {
  recursionLimit: 50, // max graph steps per run, guards against supervisor/tool loops
} as const;

// Experiment configuration defaults
export const EXPERIMENT_DEFAULTS = {
  model: MODEL_CONFIG.DEFAULT_MODEL,
  temperature: MODEL_CONFIG.DEFAULT_TEMPERATURE,
  maxIterations: 10,
  useMemory: true,
  useFactChecker: true,
} as const;
