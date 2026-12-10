/**
 * Graph narration, one channel.
 *
 * `LOG_LEVEL=silent|error|info|debug` (default `info`). Everything the graph
 * says about itself goes through here, so a caller can silence a run without
 * touching the code that produces it.
 */
type Level = "silent" | "error" | "info" | "debug";

const rank: Record<Level, number> = { silent: 0, error: 1, info: 2, debug: 3 };

function threshold(): number {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  return raw && raw in rank ? rank[raw as Level] : rank.info;
}

function emit(at: Level, scope: string, args: unknown[]): void {
  if (threshold() < rank[at]) return;
  const line = `[${scope}]`;
  if (at === "error") console.error(line, ...args);
  else console.log(line, ...args);
}

/** Progress worth showing: routing, retries, verdicts. */
export const log = (scope: string, ...args: unknown[]): void => emit("info", scope, args);

/** Failures that still surface at LOG_LEVEL=error — e.g. a tool caught its own exception. */
export const logError = (scope: string, ...args: unknown[]): void => emit("error", scope, args);

/** Noise that only matters when debugging: cache hits, timings. */
export const debugLog = (scope: string, ...args: unknown[]): void => emit("debug", scope, args);
