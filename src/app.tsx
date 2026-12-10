import { Box, Text, useApp, useInput } from "ink";
import { useCallback, useEffect, useRef } from "react";
import Layout from "./components/Layout.js";
import StatusIndicator from "./components/StatusIndicator.js";
import StreamDisplay from "./components/StreamDisplay.js";
import { useLangGraphStream } from "./hooks/useLangGraphStream.js";

interface AppProps {
  /** User query to research */
  userInput?: string;
}

export default function App({ userInput }: AppProps) {
  const { exit } = useApp();
  const { events, status, startStream, stopStream, error, finalReport, startTime } =
    useLangGraphStream({
      input: { userInput: userInput || "How does LangGraph differ from LangChain?" },
    });

  // Stable ref to startStream to avoid dependency array issues
  const startStreamRef = useRef(startStream);
  startStreamRef.current = startStream;

  // Auto-start stream on mount
  useEffect(() => {
    startStreamRef.current();
  }, []);

  // Ink renders Ctrl+C as a keypress in raw mode: its default handler only
  // unmounts, leaving the SSE socket and SDK timers holding the event loop.
  // Cancel the stream, then leave for real once Ink restored the terminal.
  const quitting = useRef(false);
  const quit = useCallback(() => {
    if (quitting.current) return;
    quitting.current = true;
    stopStream();
    exit();
    setTimeout(() => process.exit(130), 50);
  }, [exit, stopStream]);

  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
  });

  // SIGINT still arrives when stdin is not a raw TTY, e.g. piped output.
  useEffect(() => {
    process.on("SIGINT", quit);
    return () => {
      process.removeListener("SIGINT", quit);
    };
  }, [quit]);

  // Auto-exit on completion after showing result; on error, exit with a
  // non-zero code. Without a running `yarn dev` the stream times out, and a UI
  // that never exits leaves the terminal hanging with no hint.
  useEffect(() => {
    if (status === "completed") {
      const timer = setTimeout(() => {
        exit();
        // Lingering SDK handles can outlive Ink's unmount; leave for real.
        setTimeout(() => process.exit(0), 50);
      }, 2000);
      return () => clearTimeout(timer);
    }
    if (status === "error") {
      process.exitCode = 1;
      exit();
      // The LangGraph SDK retries a dead connection through p-retry, whose
      // timers are ref'd — the event loop can stay alive for minutes. Give Ink
      // a moment to paint the error frame, then leave for real.
      setTimeout(() => process.exit(1), 250);
    }
  }, [status, exit]);

  return (
    <Layout
      header={
        <Text bold color="cyan">
          LangGraph Research Agent - Streaming UI
        </Text>
      }
      footer={
        <StatusIndicator
          status={status}
          message={error || "yarn dev starts the graph server · ctrl+c to quit"}
          startTime={startTime}
        />
      }
    >
      <Box flexDirection="column" padding={1}>
        <StreamDisplay events={events} finalReport={finalReport} />
      </Box>
    </Layout>
  );
}
