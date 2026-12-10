/**
 * Bounded prompt input with a visible marker.
 *
 * Silent `.substring(0, N)` made a truncated fact-check look like a complete
 * one: the checker simply never saw the tail claims. Cut, but leave a trace in
 * both the prompt and the log.
 */

import { logError } from "./log";

/** @returns text, or a head slice with an explicit omission marker. */
export function truncate(text: string, maxChars: number, label: string): string {
  if (text.length <= maxChars) return text;

  const omitted = text.length - maxChars;
  logError("truncate", `${label}: dropped ${omitted} of ${text.length} chars`);
  return `${text.slice(0, maxChars)}\n\n…[truncated: ${omitted} of ${text.length} chars omitted]`;
}
