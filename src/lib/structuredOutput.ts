import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import type { z } from "zod";
import { log } from "./log";
import { retry } from "./retry";

/**
 * Runs `withStructuredOutput` with a retry around validation failures.
 * Shared by every node that needs a typed LLM response.
 */
export async function invokeStructured<T>(
  llm: BaseChatModel,
  messages: BaseMessage[],
  schema: z.ZodType<T>,
  options: { name?: string; label?: string; maxAttempts?: number } = {},
): Promise<T> {
  const { name = "structuredOutput", label = "structuredOutput", maxAttempts = 2 } = options;

  return retry(
    async () => {
      const structuredLlm = llm.withStructuredOutput(schema as any, {
        name,
        strict: false,
        // 9Router/OpenCode-Go models silently return empty content for the
        // jsonSchema response_format; tool calling is the reliable path.
        method: "functionCalling",
      }) as any;
      const result = await structuredLlm.invoke(messages as any);

      if (!result || typeof result !== "object") {
        throw new Error(`Invalid structure returned from ${name}`);
      }

      return result as T;
    },
    {
      maxAttempts,
      initialDelay: 500,
      backoffMultiplier: 2,
      // The documented contract: validation failures retry. A schema error is a
      // plain Error with no status, so the default policy (429/5xx only) would
      // let it fail the node on the first try.
      retryOn: (error) => {
        const status = (error as { status?: number }).status;
        return !status || status === 429 || status >= 500;
      },
      onRetry: (attempt, error, delay) => {
        log(
          label,
          `${name} validation retry ${attempt}/${maxAttempts} after ${Math.round(delay)}ms due to:`,
          error instanceof Error ? error.message : String(error),
        );
      },
    },
  );
}
