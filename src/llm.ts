import "dotenv/config";
import { ChatOpenAI } from "@langchain/openai";
import { InMemoryCache } from "@langchain/core/caches";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";
import { MODEL_CONFIG, getLlmConfig } from "./config";

const llmCache = new InMemoryCache();

// Provider comes from LLM_BASE_URL / LLM_API_KEY / LLM_MODEL (.env) — any
// OpenAI-compatible endpoint that supports tool calling + structured output.
const { apiKey, baseUrl } = getLlmConfig();

/**
 * Extra request-body fields. `reasoningEffort` is a typed option, but
 * @langchain/openai 1.8.6 only forwards it for model ids its own
 * `isReasoningModel()` recognises (and never reads the constructor field), so
 * gateway-prefixed ids such as `ocg/…` silently drop it. `modelKwargs` is
 * spread into the request body verbatim, which works for any provider.
 */
function bodyOverrides(): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  const effort = process.env.LLM_REASONING_EFFORT?.trim();
  if (effort) overrides.reasoning_effort = effort;
  const raw = process.env.LLM_EXTRA_BODY?.trim();
  if (raw) Object.assign(overrides, JSON.parse(raw)); // bad JSON throws: fail loud
  return overrides;
}

/**
 * EXPERIMENT_MODE=1: append one entry per LLM call to globalThis.__expUsage.
 * `node` is the LangGraph node that issued the call (from `langgraph_node`
 * metadata, inherited through the graph's async context), `ms` its wall time.
 * Extra fields are additive: existing consumers read `usage`/`tokenUsage`.
 */
export const usageRecorder: BaseCallbackHandler = new (class extends BaseCallbackHandler {
  name = "expUsage";
  private starts = new Map<string, { node: string | null; at: number }>();

  handleChatModelStart(
    _llm: unknown,
    _messages: unknown,
    runId: string,
    _parentRunId?: string,
    _extraParams?: Record<string, unknown>,
    _tags?: string[],
    metadata?: Record<string, unknown>,
  ) {
    const ns = metadata?.langgraph_checkpoint_ns;
    const node =
      (typeof metadata?.langgraph_node === "string" ? metadata.langgraph_node : undefined) ??
      (typeof ns === "string" ? ns.split("|").pop()?.split(":")[0] || null : null);
    this.starts.set(runId, { node, at: Date.now() });
  }

  handleLLMEnd(output: LLMResult, runId: string) {
    const gen = output.generations?.[0]?.[0] as
      | { message?: { usage_metadata?: unknown } }
      | undefined;
    const started = this.starts.get(runId);
    this.starts.delete(runId);
    const store = ((globalThis as { __expUsage?: unknown[] }).__expUsage ??= []);
    store.push({
      node: started?.node ?? null,
      ms: started ? Date.now() - started.at : null,
      usage: gen?.message?.usage_metadata ?? null,
      tokenUsage: (output.llmOutput as { tokenUsage?: unknown } | undefined)?.tokenUsage ?? null,
    });
  }
})();

export const llm = new ChatOpenAI({
  model: MODEL_CONFIG.DEFAULT_MODEL,  // LLM_MODEL
  temperature: MODEL_CONFIG.DEFAULT_TEMPERATURE,
  cache: llmCache,
  configuration: {
    apiKey,
    baseURL: baseUrl,
  },
  modelKwargs: bodyOverrides(),
  ...(process.env.EXPERIMENT_MODE === "1" ? { callbacks: [usageRecorder] } : {}),
});
