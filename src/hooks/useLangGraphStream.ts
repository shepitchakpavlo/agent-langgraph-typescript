import { Client } from "@langchain/langgraph-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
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
  /** Abort the in-flight stream and its pending connection. */
  stopStream: () => void;
  error?: string;
  /** Final report text, kept for display after the stream ends. */
  finalReport?: string;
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
  const [finalReport, setFinalReport] = useState<string | undefined>();
  const [startTime, setStartTime] = useState<Date | undefined>();
  const abortRef = useRef<AbortController | null>(null);

  const stopStream = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  // Unmount (Ink's ctrl+c path included) must cancel the SSE read and the
  // SDK's timers, or the process stays alive with no visible work.
  useEffect(() => () => abortRef.current?.abort(), []);

  const startStream = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    setStatus("loading");
    setError(undefined);
    setEvents([]);
    setFinalReport(undefined);
    setStartTime(new Date());

    try {
      // Create client and thread with 5 second timeout. The timer must be
      // cleared: a ref'd 5s timeout outlives the stream and delays exit.
      const client = new Client({ apiUrl });

      const threadPromise = threadId
        ? client.threads.get(threadId, { signal })
        : client.threads.create({ signal });

      let timer: ReturnType<typeof setTimeout> | undefined;
      const thread = await Promise.race([
        threadPromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Connection timeout")), 5000);
        }),
      ]).finally(() => clearTimeout(timer));

      setStatus("active");

      // Stream events from LangGraph
      const streamResponse = await client.runs.stream(thread.thread_id, assistantId, {
        input,
        streamMode: ["updates"],
        signal,
      });

      let stream = emptyStreamState();
      for await (const chunk of streamResponse) {
        // Small delay to allow React/Ink to re-render between updates
        // This prevents the async iterator from blocking the render cycle
        await new Promise((resolve) => setTimeout(resolve, 10));

        stream = reduceStreamChunk(stream, chunk);
        setEvents(stream.events);
        if (stream.finalReport) setFinalReport(stream.finalReport);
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
      // An abort is a deliberate stop (unmount or ctrl+c), not a failure.
      if (signal.aborted) return;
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
    } finally {
      // Release the connection; a finished SSE response can still hold
      // keep-alive handles that keep the event loop alive.
      controller.abort();
    }
  }, [assistantId, apiUrl, threadId, input]);

  return {
    events,
    status,
    startStream,
    stopStream,
    error,
    finalReport,
    startTime,
  };
}
