import { describe, expect, it, vi } from "vitest";
import { retry } from "./retry";

// maxDelay clamps the jitter, so the whole file runs in a few milliseconds.
const fast = { maxAttempts: 3, initialDelay: 1, maxDelay: 1 };

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

describe("retry", () => {
  it("retries a 429 and returns the eventual result", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(httpError("rate limited", 429))
      .mockResolvedValueOnce("ok");
    const onRetry = vi.fn();

    await expect(retry(fn, { ...fast, onRetry })).resolves.toBe("ok");

    expect(fn).toHaveBeenCalledTimes(2);
    // The callback owns the message, so it must know which attempt failed.
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error), expect.any(Number));
  });

  it("does not retry a 400", async () => {
    const fn = vi.fn<() => Promise<never>>().mockRejectedValue(httpError("bad request", 400));

    await expect(retry(fn, fast)).rejects.toThrow("bad request");

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries a timeout-style abort (AbortSignal.timeout)", async () => {
    const fn = vi.fn<() => Promise<never>>().mockRejectedValue(
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      }),
    );

    await expect(retry(fn, fast)).rejects.toThrow("aborted due to timeout");

    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("retries a fetch failure whose errno sits on cause.code", async () => {
    const fn = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }));

    await expect(retry(fn, fast)).rejects.toThrow("fetch failed");

    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not retry a 404", async () => {
    const fn = vi.fn<() => Promise<never>>().mockRejectedValue(httpError("missing", 404));

    await expect(retry(fn, fast)).rejects.toThrow("missing");

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("throws the last error once the attempts are exhausted", async () => {
    const fn = vi
      .fn<() => Promise<never>>()
      .mockRejectedValueOnce(httpError("boom 1", 500))
      .mockRejectedValueOnce(httpError("boom 2", 500))
      .mockRejectedValueOnce(httpError("boom 3", 500));

    await expect(retry(fn, fast)).rejects.toThrow("boom 3");

    expect(fn).toHaveBeenCalledTimes(3);
  });
});
