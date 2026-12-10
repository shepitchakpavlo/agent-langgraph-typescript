/**
 * The demo seam is the only thing standing between a reviewer and a run that
 * needs no keys, so it gets a test: the research script must terminate, the
 * structured payloads must satisfy the real zod schemas, and the canned tools
 * must carry the production tool names (ToolNode looks them up by name).
 */

import type { AIMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { FactCheckReportSchema } from "../schemas/factCheckReport";
import { ResearchSummarySchema } from "../schemas/researchSummary";
import { queryMemoryTool } from "../tools/queryMemory";
import { evaluateRAGTool } from "../tools/ragasEvaluation";
import { saveMemoryTool } from "../tools/saveMemory";
import { webSearch } from "../tools/webSearch";
import { demoLlm, demoTools, isDemo } from "./demo";

type FakeClient = {
  bindTools: () => FakeClient;
  invoke: () => Promise<AIMessage>;
  withStructuredOutput: () => { invoke: () => Promise<unknown> };
};

const client = (node: Parameters<typeof demoLlm>[0]) => demoLlm(node) as FakeClient;

describe("demo mode", () => {
  it("is off unless DEMO_MODE=1", () => {
    expect(isDemo()).toBe(false);
  });

  it("scripts three tool rounds then answers, so the tool loop terminates", async () => {
    const research = client("researchAgent").bindTools();
    const names: string[] = [];

    for (let turn = 0; turn < 3; turn += 1) {
      const message = await research.invoke();
      names.push(...(message.tool_calls ?? []).map((call) => call.name));
      expect(message.tool_calls).toHaveLength(1);
    }

    const final = await research.invoke();
    expect(final.tool_calls ?? []).toHaveLength(0);
    expect(names).toEqual(["query_memory", "web_search", "save_to_memory"]);
  });

  it("returns a research summary that passes the analyst schema", async () => {
    const structured = client("analystAgent").withStructuredOutput();
    const parsed = ResearchSummarySchema.safeParse(await structured.invoke());
    expect(parsed.success).toBe(true);
  });

  it("returns a fact-check report that passes the fact-checker schema", async () => {
    const structured = client("factCheckerAgent").withStructuredOutput();
    const parsed = FactCheckReportSchema.safeParse(await structured.invoke());
    expect(parsed.success).toBe(true);
  });

  it("writes a non-empty report", async () => {
    const message = await client("writerAgent").invoke();
    expect(String(message.content).length).toBeGreaterThan(200);
  });

  it("exposes the production tool names in the same order", () => {
    expect(demoTools.map((tool) => tool.name)).toEqual([
      webSearch.name,
      queryMemoryTool.name,
      saveMemoryTool.name,
      evaluateRAGTool.name,
    ]);
  });
});
