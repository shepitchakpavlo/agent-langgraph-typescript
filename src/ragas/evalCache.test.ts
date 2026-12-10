/**
 * Vitest suite for the eval graph-output disk cache (no network).
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cacheKey, computeSourceFingerprint, readCached, writeCached } from "./evalCache";

let tempDir: string;

beforeAll(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "eval-cache-test-"));
});

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

/** Minimal fake source tree: graph.ts + one node + files the fingerprint must ignore. */
async function makeTree(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "eval-fp-"));
  await fs.mkdir(path.join(root, "nodes"), { recursive: true });
  await fs.mkdir(path.join(root, "ragas"), { recursive: true });
  await fs.writeFile(path.join(root, "graph.ts"), "v1");
  await fs.writeFile(path.join(root, "nodes", "writerAgent.ts"), "prompt v1");
  await fs.writeFile(path.join(root, "nodes", "writerAgent.test.ts"), "ignored");
  await fs.writeFile(path.join(root, "ragas", "evaluate.ts"), "ignored");
  return root;
}

describe("evalCache", () => {
  it("returns the same key for the same question and fingerprint", () => {
    expect(cacheKey("What is LangGraph?", "fp-1")).toBe(cacheKey("What is LangGraph?", "fp-1"));
    expect(cacheKey("What is LangGraph?", "fp-1")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns different keys for different questions", () => {
    expect(cacheKey("What is LangGraph?", "fp-1")).not.toBe(cacheKey("What is LangChain?", "fp-1"));
  });

  it("round-trips a written entry through readCached", async () => {
    const key = cacheKey("round-trip", "fp-1");
    const value = { finalReport: "# Report", researchData: ["chunk-a", "chunk-b"] };

    await writeCached(key, value, tempDir);
    await expect(readCached(key, tempDir)).resolves.toEqual(value);
  });

  it("returns null for a missing entry", async () => {
    await expect(readCached(cacheKey("missing", "fp-1"), tempDir)).resolves.toBeNull();
  });
});

describe("fingerprint invalidation", () => {
  it("is stable for an unchanged tree and model", async () => {
    const root = await makeTree();
    const a = await computeSourceFingerprint(root, "model-a");
    const b = await computeSourceFingerprint(root, "model-a");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    await fs.rm(root, { recursive: true, force: true });
  });

  it("changes when a node source file changes", async () => {
    const root = await makeTree();
    const before = await computeSourceFingerprint(root, "model-a");
    await fs.writeFile(path.join(root, "graph.ts"), "v2");
    expect(await computeSourceFingerprint(root, "model-a")).not.toBe(before);
    await fs.rm(root, { recursive: true, force: true });
  });

  it("changes when the model changes", async () => {
    const root = await makeTree();
    const before = await computeSourceFingerprint(root, "model-a");
    expect(await computeSourceFingerprint(root, "model-b")).not.toBe(before);
    await fs.rm(root, { recursive: true, force: true });
  });

  it("ignores tests and the ragas/ eval machinery", async () => {
    const root = await makeTree();
    const before = await computeSourceFingerprint(root, "model-a");
    await fs.writeFile(path.join(root, "nodes", "writerAgent.test.ts"), "still ignored");
    await fs.writeFile(path.join(root, "ragas", "evaluate.ts"), "still ignored");
    expect(await computeSourceFingerprint(root, "model-a")).toBe(before);
    await fs.rm(root, { recursive: true, force: true });
  });
});
