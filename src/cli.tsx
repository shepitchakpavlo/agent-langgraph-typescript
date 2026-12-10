#!/usr/bin/env node
import { render } from "ink";
import App from "./app.js";

// yarn ui "your question" — no argument falls back to the app's built-in demo question.
// Ctrl+C is handled by the app (abort the stream, then exit 130); Ink's default
// handler only unmounts, which leaves SDK sockets and timers running.
render(<App userInput={process.argv.slice(2).join(" ") || undefined} />, {
  exitOnCtrlC: false,
});
