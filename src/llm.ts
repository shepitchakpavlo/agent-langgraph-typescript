import "dotenv/config";
import { ChatOpenAI } from "@langchain/openai";
import { InMemoryCache } from "@langchain/core/caches";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";
import {
  MODEL_CONFIG,
  getLlmConfig,
  resolveNodeLlm,
  resolveTemperature,
  type LlmNode,
  type Temperature,
} from "./config";
import { demoLlm, isDemo } from "./lib/demo";

const llmCache = new InMemoryCache();

// Provider comes from LLM_BASE_URL / LLM_API_KEY / LLM_MODEL (.env) — any
// OpenAI-compatible endpoint that supports tool calling + structured output.
const { apiKey, baseUrl } = getLlmConfig();

/**
 * Extra request-body fields. `reasoningEffort` is a typed option, but
 * @langchain/openai 1.8.6 only forwards it for model ids its own
 * `isReasoningModel()` recognises (and never reads the constructor field), so
 * gateway-prefixed ids such as `vendor/model` silently drop it. `modelKwargs` is
 * spread into the request body verbatim, which works for any provider.
 */
function bodyOverrides(effort?: string): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  const resolved = effort ?? process.env.LLM_REASONING_EFFORT?.trim();
  if (resolved) overrides.reasoning_effort = resolved;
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

function buildLlm(
  model: string,
  effort: string | undefined,
  temperature: Temperature
): ChatOpenAI {
  // Opt in only when the gateway really implements /v1/responses.
  const useResponsesApi = process.env.LLM_USE_RESPONSES_API === "1";
  const client = new ChatOpenAI({
    model,
    // Spread, don't set to undefined: some models reject `temperature` with a
    // 400 (unsupported_parameter), and the constructor's
    // `fields?.temperature ?? this.temperature` re-adds a default when the key
    // is present. An absent key leaves the field undefined, and the request
    // body drops undefined values.
    ...(temperature === "omit" ? {} : { temperature }),
    useResponsesApi,
    cache: llmCache,
    configuration: {
      apiKey,
      baseURL: baseUrl,
    },
    modelKwargs: bodyOverrides(effort),
    ...(process.env.EXPERIMENT_MODE === "1" ? { callbacks: [usageRecorder] } : {}),
  });

  // @langchain/openai sends gpt-5.6*/codex ids to /v1/responses no matter what
  // `useResponsesApi: false` says; most gateways speak chat/completions only.
  if (!useResponsesApi) (client as any)._useResponsesApi = () => false;

  return client;
}

// One client per (node, model, effort, temperature, transport). Keyed by node
// too, so two nodes that happen to share a model still get their own client
// (and usage attribution).
const nodeClients = new Map<string, ChatOpenAI>();

/** Per-node client; env is read on every call, clients are cached. */
export function getLlm(node: LlmNode): ChatOpenAI {
  // yarn demo: scripted model, no provider call (src/lib/demo.ts).
  if (isDemo()) return demoLlm(node) as ChatOpenAI;

  const { model, effort, temperature } = resolveNodeLlm(node);
  const key = `${node}|${model}|${effort ?? ""}|${temperature}|${process.env.LLM_USE_RESPONSES_API === "1" ? "responses" : "chat"}`;
  let client = nodeClients.get(key);
  if (!client) {
    client = buildLlm(model, effort, temperature);
    nodeClients.set(key, client);
  }
  return client;
}

/** Global-fallback client (LLM_MODEL / LLM_REASONING_EFFORT), kept for compatibility. */
export const llm = buildLlm(MODEL_CONFIG.DEFAULT_MODEL, undefined, resolveTemperature());
