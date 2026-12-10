import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webSearch } from "./webSearch";

/** A dead Tavily key must reach the model as one clean line, never a raw Response. */
describe("webSearch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.TAVILY_API_KEY = "test-key";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.TAVILY_API_KEY;
    vi.restoreAllMocks();
  });

  it("maps a non-2xx to an error string carrying the status and message", async () => {
    globalThis.fetch = vi.fn(
      async () => new Response('{"detail":{"error":"usage limit exceeded"}}', { status: 432 }),
    ) as unknown as typeof fetch;

    const raw = await webSearch.invoke("langgraph toolnode quota");
    const parsed = JSON.parse(raw as string);

    expect(parsed.error).toContain("432");
    expect(parsed.error).toContain("usage limit exceeded");
    expect(raw).not.toContain("ReadableStream");
  });

  it("returns Tavily's results on success and caches the second call", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ query: "q", results: [{ title: "t", url: "u" }] }), {
          status: 200,
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = JSON.parse((await webSearch.invoke("langgraph caching question")) as string);
    const second = JSON.parse((await webSearch.invoke("langgraph caching question")) as string);

    expect(first.results.results[0]).toEqual({ title: "t", url: "u" });
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // A cache hit must report a usable age: the timestamp bug shipped "NaNh" to the model.
    expect(typeof second.cacheAge).toBe("number");
    expect(second.cacheTimestamp).toBeGreaterThan(Date.now() - 60_000);
    expect(second.message).not.toContain("NaN");
    expect(second.message).toContain("[CACHE HIT]");
  });

  it("rejects a query too short to search instead of spending a request", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const parsed = JSON.parse((await webSearch.invoke("x")) as string);

    expect(parsed.error).toContain("at least 2 characters");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
