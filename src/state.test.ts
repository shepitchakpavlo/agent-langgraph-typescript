import { describe, expect, it } from "vitest";
import { requireFinalReport } from "./state";

/**
 * The exit gate is the project's main guarantee: a run that ends without a
 * report must throw, never ship a placeholder.
 */
describe("requireFinalReport", () => {
  it("throws when the graph produced no report", () => {
    expect(() => requireFinalReport({})).toThrow(/no finalReport/i);
    expect(() => requireFinalReport({ finalReport: "   " })).toThrow(/no finalReport/i);
  });

  it("returns the trimmed report and its status on the happy path", () => {
    expect(requireFinalReport({ finalReport: " x ", verificationStatus: "verified" })).toEqual({
      report: "x",
      verificationStatus: "verified",
    });
  });

  it("defaults a missing status to pending", () => {
    expect(requireFinalReport({ finalReport: "x" }).verificationStatus).toBe("pending");
  });
});
