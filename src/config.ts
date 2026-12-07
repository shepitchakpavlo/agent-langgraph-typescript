/**
 * Central configuration for the application
 *
 * Provider-agnostic by design: every endpoint, key and model id comes from the
 * environment (see .env.example), so this project runs unchanged against any
 * OpenAI-compatible API — a local gateway, OpenRouter, OpenAI, vLLM, Ollama…
 */

import 'dotenv/config';

/** An OpenAI-compatible endpoint (chat or embeddings). */
export interface EndpointConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

// Model configuration. The ids are whatever your provider calls them.
export const MODEL_CONFIG = {
  // Default model for the production agent (needs tool calling + structured output)
  DEFAULT_MODEL: process.env.LLM_MODEL || '',
  
  // Alternative model for comparisons (e.g., model_comparison experiments)
  COMPARISON_MODEL: process.env.COMPARISON_MODEL || process.env.LLM_MODEL || '',
  
  // Model acting as LLM judge for RAGAS
  EVALUATION_MODEL: process.env.EVAL_MODEL || process.env.LLM_MODEL || '',
  
  // Default metrics for RAGAS evaluation
  DEFAULT_METRICS: ['faithfulness', 'answer_relevancy', 'context_precision', 'context_recall'] as const,
  
  // Default temperature for agent
  DEFAULT_TEMPERATURE: 0,
} as const;

function missingEnv(name: string): Error {
  return new Error(
    `${name} is not set. Copy .env.example to .env and point LLM_BASE_URL / LLM_API_KEY / LLM_MODEL / EMBEDDINGS_MODEL at any OpenAI-compatible provider.`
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

/**
 * Resolved lazily (never at import) so unit tests and tooling that only need
 * MODEL_CONFIG / RAGAS_CONFIG work without a configured provider.
 */
export function getLlmConfig(): EndpointConfig {
  return {
    baseUrl: required('LLM_BASE_URL'),
    apiKey: required('LLM_API_KEY'),
    model: MODEL_CONFIG.DEFAULT_MODEL || required('LLM_MODEL'),
  };
}

/** Judge endpoint for RAGAS — defaults to the agent endpoint. */
export function getEvaluationConfig(): EndpointConfig {
  return {
    baseUrl: optional('EVAL_BASE_URL', () => required('LLM_BASE_URL')),
    apiKey: optional('EVAL_API_KEY', () => required('LLM_API_KEY')),
    model: MODEL_CONFIG.EVALUATION_MODEL || required('LLM_MODEL'),
  };
}

/** Embeddings endpoint — defaults to the agent endpoint and key (one provider serves all). */
export function getEmbeddingsConfig(): EndpointConfig {
  return {
    baseUrl: optional('EMBEDDINGS_BASE_URL', () => required('LLM_BASE_URL')),
    apiKey: optional('EMBEDDINGS_API_KEY', () => required('LLM_API_KEY')),
    model: required('EMBEDDINGS_MODEL'),
  };
}

// RAGAS evaluation configuration (endpoints come from getEvaluationConfig/getEmbeddingsConfig)
export const RAGAS_CONFIG = {
  model: MODEL_CONFIG.EVALUATION_MODEL,
  defaultMetrics: MODEL_CONFIG.DEFAULT_METRICS,
  timeout: 180, // per-operation seconds; long reports + a slow judge exceed 120s in the tail
  concurrencyLimit: 5,  // Max parallel evaluations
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
