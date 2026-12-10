import { afterEach, describe, expect, it, vi } from "vitest";
import { debugLog, log, logError } from "./log";

describe("log", () => {
  const out = vi.spyOn(console, "log").mockImplementation(() => {});

  afterEach(() => {
    out.mockClear();
    delete process.env.LOG_LEVEL;
  });

  it("prints info and debug by default, skips debug-only at info", () => {
    process.env.LOG_LEVEL = "info";
    log("SUPERVISOR", "route", "writerAgent");
    debugLog("cache", "hit");
    expect(out).toHaveBeenCalledTimes(1);
    expect(out).toHaveBeenCalledWith("[SUPERVISOR]", "route", "writerAgent");
  });

  it("enables debug noise at LOG_LEVEL=debug", () => {
    process.env.LOG_LEVEL = "debug";
    debugLog("cache", "hit");
    expect(out).toHaveBeenCalledWith("[cache]", "hit");
  });

  it("silences everything at LOG_LEVEL=silent", () => {
    process.env.LOG_LEVEL = "silent";
    log("FINISH", "report 12 chars");
    debugLog("cache", "hit");
    expect(out).not.toHaveBeenCalled();
  });

  it("keeps logError at error level and silences it at silent", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.LOG_LEVEL = "error";
    logError("truncate", "dropped 10 chars");
    expect(err).toHaveBeenCalledWith("[truncate]", "dropped 10 chars");

    err.mockClear();
    process.env.LOG_LEVEL = "silent";
    logError("truncate", "dropped 10 chars");
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("ignores an unknown level instead of failing the run", () => {
    process.env.LOG_LEVEL = "loud";
    log("FINISH", "report 12 chars");
    expect(out).toHaveBeenCalledTimes(1);
  });
});
