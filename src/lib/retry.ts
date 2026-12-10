/**
 * Retry utility with exponential backoff for transient errors
 *
 * Handles:
 * - Network timeouts and aborts (TimeoutError, AbortError, ETIMEDOUT, ECONNABORTED)
 * - Connection resets and DNS failures (ECONNRESET, ECONNREFUSED, ENOTFOUND, EAI_AGAIN)
 * - Rate limits (HTTP 429)
 * - Server errors (HTTP 5xx)
 *
 * Does NOT retry:
 * - Client errors (HTTP 400, 401, 403, 404)
 * - Permanent failures
 */

export interface RetryOptions {
  /** Maximum number of retry attempts */
  maxAttempts: number;
  /** Initial delay in milliseconds before first retry */
  initialDelay: number;
  /** Maximum delay between retries (optional) */
  maxDelay?: number;
  /** Multiplier for exponential backoff (default: 2) */
  backoffMultiplier?: number;
  /** Function to determine if error is retryable (optional) */
  retryOn?: (error: unknown) => boolean;
  /** Callback called before each retry (optional) */
  onRetry?: (attempt: number, error: unknown, delay: number) => void;
}

/**
 * Executes an async function with retry logic and exponential backoff
 *
 * @param fn - Async function to execute
 * @param options - Retry configuration options
 * @returns Promise that resolves to the function result
 *
 * @example
 * ```ts
 * const result = await retry(
 *   () => fetchApi(),
 *   {
 *     maxAttempts: 3,
 *     initialDelay: 1000,
 *     backoffMultiplier: 2,
 *     retryOn: (error) => error.status === 429 || error.status >= 500,
 *   }
 * );
 * ```
 */
export async function retry<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const {
    maxAttempts,
    initialDelay,
    maxDelay = 10000,
    backoffMultiplier = 2,
    retryOn: customRetryOn,
    onRetry,
  } = options;

  let lastError: Error = new Error("No error occurred");

  // Default retry logic: retry on rate limits, server errors, network timeouts
  const defaultRetryOn = (error: unknown): boolean => {
    const e = error as {
      status?: number;
      code?: string;
      name?: string;
      cause?: { code?: string };
    } | null;

    // HTTP rate limits
    if (e?.status === 429) return true;

    // HTTP server errors
    if (e?.status && e.status >= 500) return true;

    // `fetch` reports a socket failure as TypeError("fetch failed") with the
    // real errno on `cause`, so both shapes have to be read.
    const code = e?.cause?.code ?? e?.code;
    if (
      code &&
      [
        "ECONNABORTED",
        "ETIMEDOUT",
        "ECONNREFUSED",
        "ECONNRESET",
        "ENOTFOUND",
        "EAI_AGAIN",
      ].includes(code)
    ) {
      return true;
    }

    // AbortSignal.timeout() sends a DOMException named TimeoutError; an aborted
    // controller sends AbortError. Both are transient.
    if (e?.name === "TimeoutError" || e?.name === "AbortError") return true;

    return false;
  };

  const shouldRetry = customRetryOn || defaultRetryOn;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error as Error;

      // Check if we should retry this error
      if (!shouldRetry(error)) {
        throw error;
      }

      // If this was the last attempt, throw the error
      if (attempt === maxAttempts) {
        throw error;
      }

      // Calculate delay with exponential backoff and jitter
      const exponentialDelay = initialDelay * backoffMultiplier ** (attempt - 1);
      const jitter = Math.random() * 100; // Add 0-100ms jitter to avoid thundering herd
      const delay = Math.min(exponentialDelay + jitter, maxDelay);

      // Call onRetry callback if provided
      if (onRetry) {
        onRetry(attempt, error, delay);
      }

      // Wait before retrying
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}
