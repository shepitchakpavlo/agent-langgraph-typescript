import { describe, expect, it } from "vitest";
import { emptyStreamState, reduceStreamChunk, streamOutcome } from "./streamEvents";

// Pure classification of SDK chunks: no React, no server. Pins the three end
// states — a graph failure arrives as an SSE `error` event, not as a throw.
describe("stream events", () => {
  it("completes a run whose updates carry a finalReport", () => {
    const state = reduceStreamChunk(emptyStreamState(), {
      event: "updates",
      data: {
        writerAgent: { finalReport: "# Report", verificationStatus: "verified" },
      },
    });

    expect(streamOutcome(state)).toBe("completed");
    expect(state.finalReport).toBe("# Report");
    expect(state.events.map((e) => e.content)).toEqual(
      expect.arrayContaining(["Report ready (8 chars)", "Verification: verified"]),
    );
  });

  it("turns an SSE error event into an error, not a completion", () => {
    const state = reduceStreamChunk(emptyStreamState(), {
      event: "error",
      data: { message: "graph exploded" },
    });

    expect(streamOutcome(state)).toBe("error");
    expect(state.error).toContain("graph exploded");
  });

  it("does not complete a stream that ended without a finalReport", () => {
    const state = reduceStreamChunk(emptyStreamState(), {
      event: "updates",
      data: { supervisor: { nextAgent: "finish" } },
    });

    expect(state.sawReport).toBe(false);
    expect(streamOutcome(state)).toBe("incomplete");
  });

  it("accumulates rendered events across chunks", () => {
    let state = emptyStreamState();
    state = reduceStreamChunk(state, {
      event: "updates",
      data: { tools: { messages: [{ name: "web_search", content: "result" }] } },
    });
    state = reduceStreamChunk(state, {
      event: "updates",
      data: { writerAgent: { finalReport: "done" } },
    });

    expect(state.events.map((e) => e.type)).toEqual(["tool", "message"]);
  });
});
