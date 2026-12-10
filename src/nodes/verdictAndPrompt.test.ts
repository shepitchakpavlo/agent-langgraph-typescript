import type { BaseMessage } from "@langchain/core/messages";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState } from "../state";
import { factCheckerAgent } from "./factCheckerAgent";
import { writerAgent } from "./writerAgent";

// The fact-checker's verdict has to agree with its own claim list, and the
// writer must never print JavaScript's "undefined" into a prompt.

const h = vi.hoisted(() => ({
  report: { verified: true, failedClaims: [] as unknown[] },
  captured: [] as BaseMessage[][],
}));

vi.mock("../llm", () => ({
  getLlm: () => ({
    invoke: async (messages: BaseMessage[]) => {
      h.captured.push(messages);
      return { content: "Final report body." };
    },
  }),
}));

vi.mock("../lib/structuredOutput", () => ({
  invokeStructured: async () => h.report,
}));

const promptText = () =>
  h.captured
    .flat()
    .map((m) => String(m.content))
    .join("\n");

const baseState = (): AgentState =>
  ({
    messages: [],
    researchData: ["LangGraph is a library for stateful agents."],
    userInput: "What is LangGraph?",
    finalReport: "The sky is blue.",
  }) as unknown as AgentState;

beforeEach(() => {
  h.report = { verified: true, failedClaims: [] };
  h.captured = [];
});

describe("factCheckerAgent verdict consistency", () => {
  it("passes a clean verdict", async () => {
    const out = await factCheckerAgent(baseState());
    expect(out.verificationStatus).toBe("verified");
  });

  it("treats verified=true with listed failures as a failure", async () => {
    h.report = {
      verified: true,
      failedClaims: [{ claim: "The sky is green.", status: "failed", correction: "blue" }],
    };
    const out = await factCheckerAgent(baseState());
    expect(out.verificationStatus).toBe("failed");
    expect(String(out.messages?.[0]?.content)).toContain("The sky is green.");
  });

  it("does not report a clean verdict when the payload says nothing at all", async () => {
    h.report = { verified: false, failedClaims: [] };
    const out = await factCheckerAgent(baseState());
    expect(out.verificationStatus).toBe("unverified");
    expect(String(out.messages?.[0]?.content)).toContain("INCONCLUSIVE");
  });
});

describe("writerAgent prompt", () => {
  it("does not print the literal word undefined on the direct path", async () => {
    await writerAgent(baseState());
    expect(promptText()).not.toContain("undefined");
  });

  it("still includes a real synthesis when one exists", async () => {
    const state = { ...baseState(), synthesis: { summary: "synthesised summary" } };
    await writerAgent(state as unknown as AgentState);
    expect(promptText()).toContain("synthesised summary");
  });
});
