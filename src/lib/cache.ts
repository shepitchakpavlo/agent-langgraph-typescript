import { InMemoryStore } from "@langchain/core/stores";
import { debugLog } from "./log";

/**
 * Result cache type for storing cached responses with timestamp and validation
 */
export interface CachedResult<T> {
  results: T;
  timestamp: number;
}

/**
 * Options for cache behavior
 */
export interface CacheOptions {
  /** TTL for cache entries in milliseconds (optional) */
  ttl?: number;
  /** Sweep expired entries once the store holds more than this many keys. */
  maxEntries?: number;
}

/**
 * Cache wrapper class to handle generic caching for any tool
 * Uses InMemoryStore to cache function results and avoid redundant API calls
 */
export class CacheWrapper<T> {
  private store: InMemoryStore;
  private options: CacheOptions;

  constructor(options: CacheOptions = {}) {
    this.store = new InMemoryStore();
    this.options = options;
  }

  /**
   * Get the whole cache entry (value + timestamp) for a given key.
   * Checks TTL if configured, returns undefined if cache is expired or not found.
   * Callers that need the age of a hit (e.g. webSearch) must use this, not `get`.
   */
  async getEntry(key: string): Promise<CachedResult<T> | undefined> {
    const cachedResults = await this.store.mget([key]);
    const cached = cachedResults[0] as CachedResult<T> | undefined;

    if (!cached) {
      return undefined;
    }

    // Check TTL if configured
    if (this.options.ttl && Date.now() - cached.timestamp > this.options.ttl) {
      // Cache expired, delete and return undefined
      await this.store.mdelete([key]);
      return undefined;
    }

    return cached;
  }

  /**
   * Get cached value for a given key
   * Checks TTL if configured, returns undefined if cache is expired or not found
   */
  async get(key: string): Promise<T | undefined> {
    return (await this.getEntry(key))?.results;
  }

  /**
   * Set cached value for a given key
   * Includes timestamp for TTL checks
   */
  async set(key: string, value: T): Promise<void> {
    await this.store.mset([[key, { results: value, timestamp: Date.now() } as CachedResult<T>]]);
    await this.evictExpired();
  }

  /**
   * TTL is only checked on read, so a key nobody asks for again would live
   * forever. Sweep when the store grows past the limit so set() stays cheap.
   */
  private async evictExpired(): Promise<void> {
    const ttl = this.options.ttl;
    if (!ttl) return; // without a TTL nothing can be expired

    const keys: string[] = [];
    for await (const key of this.store.yieldKeys()) keys.push(key);
    if (keys.length <= (this.options.maxEntries ?? 500)) return;

    const entries = (await this.store.mget(keys)) as Array<CachedResult<T> | undefined>;
    const now = Date.now();
    const expired = keys.filter((_, i) => {
      const entry = entries[i];
      return !entry || now - entry.timestamp > ttl;
    });
    if (expired.length > 0) await this.store.mdelete(expired);
  }

  /**
   * Delete cached value for a given key
   */
  async delete(key: string): Promise<void> {
    await this.store.mdelete([key]);
  }

  /**
   * Clear all cached values
   */
  async clear(): Promise<void> {
    const keys = [];
    for await (const key of this.store.yieldKeys()) {
      keys.push(key);
    }
    if (keys.length > 0) {
      await this.store.mdelete(keys);
    }
  }
}

/**
 * Higher-order function that wraps any async function with caching
 *
 * Usage:
 * ```ts
 * const searchCache = new CacheWrapper({ ttl: 300000 }); // 5 minutes
 * const cachedSearch = withCache(searchCache, async (query: string) => {
 *   // Your expensive operation here
 *   const results = await performSearch(query);
 *   return results;
 * });
 * ```
 *
 * @param cache - CacheWrapper instance
 * @param fn - Async function to wrap with caching
 * @returns Wrapped function with caching behavior
 */
export function withCache<T extends any[], R>(
  cache: CacheWrapper<R>,
  fn: (...args: T) => Promise<R>,
): (...args: T) => Promise<R> {
  return async (...args: T): Promise<R> => {
    // Generate cache key from arguments (simple for now)
    const key = JSON.stringify(args);

    // Try to get cached value
    const cached = await cache.get(key);
    if (cached !== undefined) {
      debugLog("cache", `hit for ${key.slice(0, 50)}...`);
      return cached;
    }

    // Cache miss - execute function
    debugLog("cache", `miss for ${key.slice(0, 50)}...`);
    const result = await fn(...args);

    // Cache the result
    await cache.set(key, result);

    return result;
  };
}
