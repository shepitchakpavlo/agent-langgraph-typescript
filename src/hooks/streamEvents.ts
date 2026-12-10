import type { StreamEvent } from "../components/EventRenderer";

/** Accumulated render state from the LangGraph SDK event stream. */
export interface StreamState {
  events: StreamEvent[];
  /** True once any chunk carried a finalReport; completion requires it. */
  sawReport: boolean;
  /** Latest report text, kept so the UI can show it after the stream ends. */
  finalReport?: string;
  /** Set for an SSE `error` event — the server reports graph failures this way. */
  error?: string;
}

export function emptyStreamState(): StreamState {
  return { events: [], sawReport: false };
}

/**
 * Fold one SDK chunk into render state.
 *
 * The SDK yields a failed run as an `error` event instead of throwing, so an
 * unhandled event would let the UI paint a crash as a clean finish. Pure so
 * the classification is testable without a server or React.
 */
export function reduceStreamChunk(
  state: StreamState,
  chunk: { event: string; data: unknown },
): StreamState {
  if (chunk.event === "error") {
    const message =
      typeof chunk.data === "string"
        ? chunk.data
        : JSON.stringify(chunk.data ?? "LangGraph stream error");
    return { ...state, error: message };
  }

  if (chunk.event !== "updates") return state;

  const data = (chunk.data ?? {}) as Record<string, unknown>;
  if (typeof data !== "object") return state;

  const events: StreamEvent[] = [];
  let sawReport = state.sawReport;
  let finalReport = state.finalReport;

  // LangGraph stream structure: { nodeName: { messages: [...], ...state updates } }
  for (const [nodeName, nodeOutput] of Object.entries(data)) {
    if (!nodeOutput || typeof nodeOutput !== "object") continue;

    const output = nodeOutput as Record<string, unknown>;

    // Handle supervisor routing decisions
    if (output.nextAgent) {
      events.push({
        type: "agent",
        content: `Routing to: ${output.nextAgent as string}`,
        timestamp: new Date().toISOString(),
      });
    }

    // Handle tool results
    if (nodeName === "tools" && output.messages && Array.isArray(output.messages)) {
      const toolMsg = output.messages[output.messages.length - 1] as {
        name?: string;
        content?: string;
      };
      if (toolMsg?.name) {
        events.push({
          type: "tool",
          content: `Tool: ${toolMsg.name}: ${String(toolMsg.content || "executed").slice(0, 80)}`,
          timestamp: new Date().toISOString(),
        });
      }
      continue;
    }

    // Handle agent messages (get the last AI message)
    if (output.messages && Array.isArray(output.messages)) {
      const lastMsg = output.messages[output.messages.length - 1] as {
        type?: string;
        content?: string | unknown[];
      };
      if (lastMsg?.content && lastMsg.type === "ai") {
        const content = typeof lastMsg.content === "string" ? lastMsg.content : "";
        if (content) {
          events.push({
            type: "message",
            content: `${nodeName}: ${content.slice(0, 120)}`,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }

    // Handle special state updates
    if (output.verificationStatus) {
      events.push({
        type: "agent",
        content: `Verification: ${output.verificationStatus as string}`,
        timestamp: new Date().toISOString(),
      });
    }

    if (output.finalReport) {
      sawReport = true;
      finalReport = String(output.finalReport);
      events.push({
        type: "message",
        content: `Report ready (${finalReport.length} chars)`,
        timestamp: new Date().toISOString(),
      });
    }
  }

  return events.length === 0
    ? { ...state, sawReport, finalReport }
    : { ...state, sawReport, finalReport, events: [...state.events, ...events] };
}

/** Final status of a finished stream. A run without a report is not success. */
export function streamOutcome(state: StreamState): "error" | "completed" | "incomplete" {
  if (state.error) return "error";
  return state.sawReport ? "completed" : "incomplete";
}
