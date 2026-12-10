import { Client } from "@langchain/langgraph-sdk";
import { useCallback, useState } from "react";
import type { StreamEvent } from "../components/EventRenderer";
import { emptyStreamState, reduceStreamChunk, streamOutcome } from "./streamEvents";

interface UseLangGraphStreamProps {
  apiUrl?: string;
  assistantId?: string;
  threadId?: string;
  input?: Record<string, unknown>;
}

interface UseLangGraphStreamReturn {
  events: StreamEvent[];
  status: "idle" | "loading" | "active" | "completed" | "error";
  startStream: () => Promise<void>;
  error?: string;
  /** Timestamp when the stream operation began (for elapsed time tracking) */
  startTime?: Date;
}

export function useLangGraphStream({
  apiUrl = "http://localhost:2024",
  assistantId = "agent",
  threadId,
  input = {},
}: UseLangGraphStreamProps = {}): UseLangGraphStreamReturn {
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "active" | "completed" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | undefined>();
  const [startTime, setStartTime] = useState<Date | undefined>();

  const startStream = useCallback(async () => {
    setStatus("loading");
    setError(undefined);
    setEvents([]);
    setStartTime(new Date());

    try {
      // Create client and thread with 5 second timeout
      const client = new Client({ apiUrl });

      const threadPromise = threadId ? client.threads.get(threadId) : client.threads.create();

      const thread = await Promise.race([
        threadPromise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Connection timeout")), 5000),
        ),
      ]);

      setStatus("active");

      // Stream events from LangGraph
      const streamResponse = await client.runs.stream(thread.thread_id, assistantId, {
        input,
        streamMode: ["updates"],
      });

      let stream = emptyStreamState();
      for await (const chunk of streamResponse) {
        // Small delay to allow React/Ink to re-render between updates
        // This prevents the async iterator from blocking the render cycle
        await new Promise((resolve) => setTimeout(resolve, 10));

        stream = reduceStreamChunk(stream, chunk);
        setEvents(stream.events);
        if (stream.error) {
          // The server reports a failed run as an SSE `error` event; the SDK
          // does not throw for it. Route it through the same catch as a
          // transport failure so the UI (and exit code) see an error.
          throw new Error(stream.error);
        }
      }

      // A stream that ends without a finalReport is not a completed run.
      if (streamOutcome(stream) === "incomplete") {
        throw new Error("Stream ended without a final report");
      }
      setStatus("completed");
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Connection error";

      // Graceful degradation if server not available
      console.error("LangGraph stream error:", err);
      setError(errorMessage);
      setEvents([
        {
          type: "error",
          content: `Failed to connect to LangGraph: ${errorMessage}`,
        },
      ]);
      setStatus("error");
    }
  }, [assistantId, apiUrl, threadId, input]);

  return {
    events,
    status,
    startStream,
    error,
    startTime,
  };
}
