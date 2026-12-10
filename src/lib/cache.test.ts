import { describe, expect, it, vi } from "vitest";
import { CacheWrapper, withCache } from "./cache";

describe("CacheWrapper", () => {
  it("stores a value and returns it with its timestamp", async () => {
    const cache = new CacheWrapper<{ n: number }>();
    await cache.set("k", { n: 1 });

    await expect(cache.get("k")).resolves.toEqual({ n: 1 });
    await expect(cache.getEntry("k")).resolves.toMatchObject({
      results: { n: 1 },
      timestamp: expect.any(Number),
    });
  });

  it("treats an entry as gone once its TTL has passed", async () => {
    const cache = new CacheWrapper<number>({ ttl: 10 });
    await cache.set("k", 1);
    await new Promise((resolve) => setTimeout(resolve, 25));

    await expect(cache.get("k")).resolves.toBeUndefined();
    await expect(cache.getEntry("k")).resolves.toBeUndefined();
  });

  it("evicts expired entries once the store grows past its key limit", async () => {
    const cache = new CacheWrapper<number>({ ttl: 10, maxEntries: 1 });
    await cache.set("a", 1);
    await cache.set("b", 2);
    await cache.set("c", 3);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await cache.set("d", 4);

    const keys: string[] = [];
    for await (const key of (cache as any).store.yieldKeys()) keys.push(key);
    expect(keys).toEqual(["d"]);
  });

  it("withCache calls the wrapped function once and replays the value", async () => {
    const cache = new CacheWrapper<string>();
    const fn = vi.fn(async (q: string) => `r:${q}`);
    const cached = withCache(cache, fn);

    expect(await cached("a")).toBe("r:a");
    expect(await cached("a")).toBe("r:a");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
