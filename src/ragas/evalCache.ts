/**
 * Disk cache for graph outputs of the RAGAS eval run.
 *
 * The graph run dominates `yarn eval` wall clock; answers and retrieved
 * context are deterministic for a given question + source tree + model, so
 * they are cached under data/eval-cache/<key>.json and reused across runs.
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** Cached graph output: final report plus the chunks the researcher gathered. */
export interface CachedGraphOutput {
  finalReport: string;
  researchData: unknown[];
  /** How the graph ended: verified / unverified / skipped. Optional so old entries still read. */
  verificationStatus?: string;
}

/** Env toggle: EVAL_CACHE=0 disables both reads and writes. */
function cacheDisabled(): boolean {
  return process.env.EVAL_CACHE === "0";
}

/** Default cache directory (repo-root relative, like the eval report). */
function defaultCacheDir(): string {
  return path.join(process.cwd(), "data", "eval-cache");
}

/**
 * Stable cache key for a question + source fingerprint.
 *
 * @param question - Eval question text.
 * @param fingerprint - Output of {@link sourceFingerprint}.
 * @returns Hex sha256 digest.
 */
export function cacheKey(question: string, fingerprint: string): string {
  return createHash("sha256").update(`${fingerprint}\n${question}`).digest("hex");
}

/**
 * Fingerprint of everything that changes a graph answer: the model id plus
 * every .ts under src/ except the eval machinery itself and tests (agent
 * prompts, tools, schemas and config live there). Editing any of them or
 * switching LLM_MODEL invalidates cached outputs.
 *
 * Exported un-memoized so tests can point it at a temp tree and a fake model.
 *
 * @param srcDir - Source root, defaults to <cwd>/src.
 * @param model - Model id, defaults to LLM_MODEL.
 * @returns Hex sha256 digest.
 */
export async function computeSourceFingerprint(
  srcDir: string = path.join(process.cwd(), "src"),
  model: string = process.env.LLM_MODEL ?? "",
): Promise<string> {
  const files = (await fs.readdir(srcDir, { recursive: true }))
    .filter((file) => typeof file === "string" && file.endsWith(".ts"))
    .filter((file) => !file.startsWith(`ragas${path.sep}`) && !file.endsWith(".test.ts"))
    .filter((file) => file !== "run-evaluation.ts")
    .sort()
    .map((file) => path.join(srcDir, file));

  const hash = createHash("sha256");
  hash.update(`model:${model}\n`);
  for (const file of files) {
    hash.update(await fs.readFile(file));
  }
  return hash.digest("hex");
}

/** Fingerprint memoized once per process (a failed attempt is retried). */
let fingerprintPromise: Promise<string> | null = null;

/** Process-wide fingerprint of the current source tree + model. */
export function sourceFingerprint(): Promise<string> {
  if (!fingerprintPromise) {
    fingerprintPromise = computeSourceFingerprint().catch((error: unknown) => {
      fingerprintPromise = null;
      throw error;
    });
  }
  return fingerprintPromise;
}

/**
 * Read a cached graph output. Missing, unreadable or malformed entries yield
 * null; this never throws.
 *
 * @param key - Key from {@link cacheKey}.
 * @param dir - Cache directory override (tests); defaults to data/eval-cache.
 */
export async function readCached(
  key: string,
  dir: string = defaultCacheDir(),
): Promise<CachedGraphOutput | null> {
  if (cacheDisabled()) return null;

  try {
    const raw = await fs.readFile(path.join(dir, `${key}.json`), "utf8");
    const parsed = JSON.parse(raw) as Partial<CachedGraphOutput>;
    if (typeof parsed.finalReport !== "string" || !Array.isArray(parsed.researchData)) {
      return null;
    }
    return {
      finalReport: parsed.finalReport,
      researchData: parsed.researchData,
      verificationStatus:
        typeof parsed.verificationStatus === "string" ? parsed.verificationStatus : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Persist a successful graph output. Disabled by EVAL_CACHE=0.
 *
 * @param key - Key from {@link cacheKey}.
 * @param value - Graph output to cache.
 * @param dir - Cache directory override (tests); defaults to data/eval-cache.
 */
export async function writeCached(
  key: string,
  value: CachedGraphOutput,
  dir: string = defaultCacheDir(),
): Promise<void> {
  if (cacheDisabled()) return;

  // A cache failure must never fail an eval run whose graph call succeeded.
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${key}.json`), JSON.stringify(value), "utf8");
  } catch (error) {
    console.warn(
      `[evalCache] write failed for ${key}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
