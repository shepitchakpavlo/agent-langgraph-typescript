#!/usr/bin/env node
import { render } from "ink";
import App from "./app.js";

// yarn ui "your question" — no argument falls back to the app's built-in demo question.
render(<App userInput={process.argv.slice(2).join(" ") || undefined} />);
