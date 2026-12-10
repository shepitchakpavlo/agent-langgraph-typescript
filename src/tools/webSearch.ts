import { DynamicTool } from "@langchain/core/tools";
import { CacheWrapper, withCache } from "../lib/cache";
import { log } from "../lib/log";
import { retry } from "../lib/retry";

/**
 * Tavily search, called directly over HTTP.
 *
 * Rejected: `@langchain/tavily`'s `TavilySearch` wrapper — on a non-2xx it prints
 * the raw `Response` object to stdout (`dist/utils.js`), which buried the graph
 * trace whenever the key hit its quota. One POST plus an explicit status check
 * keeps the failure a normal `Error` with `.status`, so `retry` can decide.
 */

const TAVILY_URL = "https://api.tavily.com/search";
const TIMEOUT_MS = 20000;

// Cache wrapper with 5-minute TTL for search results
const searchCache = new CacheWrapper<CachedSearchResult>({ ttl: 300000 });

type CachedSearchResult = {
  query: string;
  results: unknown;
  cached: boolean;
};

async function performSearch(query: string): Promise<CachedSearchResult> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) throw new Error("TAVILY_API_KEY is not set");

  const response = await fetch(TAVILY_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ api_key: apiKey, query, max_results: 5, search_depth: "basic" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    // Tavily's own message is the useful part; keep it short and on one line.
    const body = (await response.text()).replace(/\s+/g, " ").slice(0, 200);
    const error = new Error(`Tavily HTTP ${response.status}: ${body}`) as Error & {
      status: number;
    };
    error.status = response.status;
    throw error;
  }

  return { query, results: await response.json(), cached: false };
}

// 4xx is not retryable (`retry` reads .status), 5xx and timeouts are.
const searchWithRetry = withCache(searchCache, (query: string) =>
  retry(() => performSearch(query), {
    maxAttempts: 3,
    initialDelay: 1000,
    onRetry: (attempt, error, delay) => {
      log(
        "WebSearch",
        `Retry attempt ${attempt}/3 after ${Math.round(delay)}ms: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    },
  }),
);

// Helper to format cache age
function formatAge(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

export const webSearch = new DynamicTool({
  name: "web_search",
  description: "Search the web for a given query to find factual information and research details.",
  func: async (query: string) => {
    // Validate query before proceeding
    if (!query || typeof query !== "string" || query.trim().length < 2) {
      return JSON.stringify({
        error: `Invalid query: must be at least 2 characters`,
        query: query || "undefined",
      });
    }

    try {
      const cacheKey = JSON.stringify([query]);

      // Check cache BEFORE executing to determine hit/miss.
      // `getEntry` keeps the timestamp; `get` returns the bare results.
      const cachedEntry = await searchCache.getEntry(cacheKey);
      const isCacheHit = cachedEntry !== undefined;

      const result = await searchWithRetry(query);

      // Computed from the entry timestamp so the model sees a real age, never "NaN".
      const cacheAge = cachedEntry ? Date.now() - cachedEntry.timestamp : undefined;

      const response = {
        query: result.query,
        results: result.results,
        cached: isCacheHit,
        cacheTimestamp: cachedEntry?.timestamp,
        cacheAge,
        message:
          cacheAge === undefined
            ? "[CACHE MISS] Performed fresh web search"
            : `[CACHE HIT] Showing cached results from ${formatAge(cacheAge)}`,
      };

      return JSON.stringify(response, null, 2);
    } catch (error: any) {
      return JSON.stringify({
        error: error.message || error,
        query: query,
      });
    }
  },
});
