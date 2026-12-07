import "dotenv/config";
import { ChatOpenAI } from "@langchain/openai";
import { InMemoryCache } from "@langchain/core/caches";
import { MODEL_CONFIG, getLlmConfig } from "./config";

const llmCache = new InMemoryCache();

// Provider comes from LLM_BASE_URL / LLM_API_KEY / LLM_MODEL (.env) — any
// OpenAI-compatible endpoint that supports tool calling + structured output.
const { apiKey, baseUrl } = getLlmConfig();

export const llm = new ChatOpenAI({
  model: MODEL_CONFIG.DEFAULT_MODEL,  // LLM_MODEL
  temperature: MODEL_CONFIG.DEFAULT_TEMPERATURE,
  cache: llmCache,
  configuration: {
    apiKey,
    baseURL: baseUrl,
  },
});
