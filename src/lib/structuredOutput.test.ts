/**
 * invokeStructured retry policy: a schema/validation failure is a plain Error
 * with no HTTP status, so it only retries because of the explicit `retryOn`.
 * The fake model is a stand-in: invokeStructured touches nothing but
 * withStructuredOutput().invoke().
 */

import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { invokeStructured } from "./structuredOutput";

const Schema = z.object({ ok: z.boolean() });

function fakeLlm(results: Array<() => unknown>) {
  const invoke = vi.fn(async () => {
    const next = results.shift();
    if (!next) throw new Error("fakeLlm: no queued result");
    return next();
  });
  const llm = { withStructuredOutput: () => ({ invoke }) } as unknown as BaseChatModel;
  return { llm, invoke };
}

describe("invokeStructured", () => {
  it("retries a plain validation error and returns the next result", async () => {
    const { llm, invoke } = fakeLlm([
      () => {
        throw new Error("schema validation failed");
      },
      () => ({ ok: true }),
    ]);

    await expect(invokeStructured(llm, [], Schema)).resolves.toEqual({ ok: true });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error", async () => {
    const { llm, invoke } = fakeLlm([
      () => {
        throw Object.assign(new Error("bad request"), { status: 400 });
      },
    ]);

    await expect(invokeStructured(llm, [], Schema)).rejects.toThrow("bad request");
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
