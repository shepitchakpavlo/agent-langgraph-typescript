/**
 * Table tests for the deterministic supervisor (no LLM, no network).
 *
 * The whole point of the router rewrite: same state → same next node, and the
 * graph can never end without a report.
 */

import { describe, expect, it } from "vitest";
import type { FactCheckReport } from "../schemas/factCheckReport";
import type { ResearchSummary } from "../schemas/researchSummary";
import { type AgentState, NODES } from "../state";
import { supervisor } from "./supervisor";

function state(overrides: Partial<AgentState> = {}): AgentState {
  return {
    messages: [],
    researchData: [],
    synthesis: undefined,
    finalReport: undefined,
    mode: undefined,
    verificationStatus: "pending",
    factCheckReport: undefined,
    nextAgent: NODES.RESEARCHER,
    userInput: "q",
    writerAttempts: 0,
    researcherAttempts: 0,
    maxAttempts: 3,
    ...overrides,
  } as AgentState;
}

const report = (status: "failed" | "unverifiable"): FactCheckReport => ({
  verified: false,
  failedClaims: [{ claim: "x", status, correction: "y" }],
});

const synthesis = { summary: "s", keyPoints: [] } as unknown as ResearchSummary;

describe("supervisor routing table", () => {
  it("dispatches the researcher first and counts the attempt", () => {
    expect(supervisor(state())).toMatchObject({
      nextAgent: NODES.RESEARCHER,
      researcherAttempts: 1,
    });
  });

  it("asks the assessor once research exists and mode is undecided", () => {
    expect(supervisor(state({ researchData: ["a"] }))).toEqual({ nextAgent: NODES.ASSESSOR });
  });

  it("full mode goes to the analyst before the writer", () => {
    expect(supervisor(state({ researchData: ["a"], mode: "full" }))).toEqual({
      nextAgent: NODES.ANALYST,
    });
    expect(supervisor(state({ researchData: ["a"], mode: "full", synthesis }))).toMatchObject({
      nextAgent: NODES.WRITER,
      writerAttempts: 1,
    });
  });

  it("direct mode writes straight through, skipping analysis", () => {
    expect(
      supervisor(state({ researchData: ["a"], mode: "direct", verificationStatus: "skipped" })),
    ).toMatchObject({ nextAgent: NODES.WRITER });
    expect(
      supervisor(state({ finalReport: "r", mode: "direct", verificationStatus: "skipped" })),
    ).toEqual({ nextAgent: "FINISH" });
  });

  it("routes a pending report to the fact-checker", () => {
    expect(supervisor(state({ finalReport: "r", mode: "full" }))).toEqual({
      nextAgent: NODES.FACT_CHECKER,
    });
  });

  it("finishes only when the report is verified, skipped or already marked unverified", () => {
    for (const verificationStatus of ["verified", "skipped", "unverified"] as const) {
      expect(supervisor(state({ finalReport: "r", mode: "full", verificationStatus }))).toEqual({
        nextAgent: "FINISH",
      });
    }
  });

  it("sends contradictions back to the writer, missing data back to the researcher", () => {
    expect(
      supervisor(
        state({
          finalReport: "r",
          mode: "full",
          verificationStatus: "failed",
          factCheckReport: report("failed"),
        }),
      ),
    ).toMatchObject({ nextAgent: NODES.WRITER, writerAttempts: 1 });

    expect(
      supervisor(
        state({
          finalReport: "r",
          mode: "full",
          verificationStatus: "failed",
          factCheckReport: report("unverifiable"),
        }),
      ),
    ).toMatchObject({ nextAgent: NODES.RESEARCHER, researcherAttempts: 1 });
  });

  it("caps out to an unverified finish instead of looping", () => {
    expect(
      supervisor(
        state({
          finalReport: "r",
          mode: "full",
          verificationStatus: "failed",
          factCheckReport: report("failed"),
          writerAttempts: 3,
        }),
      ),
    ).toEqual({ nextAgent: "FINISH", verificationStatus: "unverified" });

    expect(
      supervisor(
        state({
          finalReport: "r",
          mode: "full",
          verificationStatus: "failed",
          factCheckReport: report("unverifiable"),
          researcherAttempts: 3,
        }),
      ),
    ).toEqual({ nextAgent: "FINISH", verificationStatus: "unverified" });
  });

  it("never dispatches the researcher past the cap", () => {
    expect(supervisor(state({ researcherAttempts: 3 }))).toMatchObject({
      nextAgent: NODES.WRITER,
    });
  });
});
