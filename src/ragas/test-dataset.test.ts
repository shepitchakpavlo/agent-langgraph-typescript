/**
 * Contract for the RAGAS question set.
 *
 * `run-evaluation.ts` sends only `question` to the graph and scores the graph's
 * own report against `reference`, so a sample is exactly {question, reference}.
 * A field nobody reads is a field that lies about what is being tested.
 */
import { describe, expect, it } from "vitest";
import { testDataset } from "./test-dataset";

const MIN_SAMPLES = 40;
const QUESTION_WORDS = [8, 30] as const;
const REFERENCE_WORDS = [25, 120] as const;

/** Volatile or hedged content makes a reference ungradeable: it ages out or blurs the target. */
const BANNED = [
  /\b(19|20)\d\d\b/, // years
  /\bv?\d+\.\d+(\.\d+)?\b/, // version numbers
  /\d+\s?%/, // benchmark percentages
  /[$€£]\s?\d/, // prices
  /\b(probably|maybe|might|possibly|presumably|arguably|seems|appears)\b/i,
  /\bas of\b/i,
  /\bcurrently\b/i,
  /https?:\/\//,
  /^#|\*\*/,
];

/** A question must stand on its own; a reference may legitimately say "this loop". */
const BANNED_IN_QUESTION = [/\b(this|the above|previous answer|aforementioned)\b/i];

const words = (s: string) => s.trim().split(/\s+/).length;

/** Content words only — stopwords would make every pair look alike. */
const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3),
  );

const jaccard = (a: Set<string>, b: Set<string>) => {
  const inter = [...a].filter((w) => b.has(w)).length;
  return inter / (a.size + b.size - inter || 1);
};

describe("RAGAS test dataset contract", () => {
  it("has enough samples to score every metric with a usable mean", () => {
    expect(testDataset.length).toBeGreaterThanOrEqual(MIN_SAMPLES);
  });

  it("carries only the fields the evaluator reads", () => {
    for (const [i, sample] of testDataset.entries()) {
      expect(Object.keys(sample).sort(), `sample ${i}`).toEqual(["question", "reference"]);
    }
  });

  it("has well-formed, self-contained questions", () => {
    for (const [i, sample] of testDataset.entries()) {
      const q = sample.question ?? "";
      expect(q.endsWith("?"), `sample ${i} must end with '?'`).toBe(true);
      expect(q.match(/\?/g)?.length, `sample ${i} must ask exactly one question`).toBe(1);
      expect(words(q), `sample ${i} question length`).toBeGreaterThanOrEqual(QUESTION_WORDS[0]);
      expect(words(q), `sample ${i} question length`).toBeLessThanOrEqual(QUESTION_WORDS[1]);
      for (const pattern of [...BANNED, ...BANNED_IN_QUESTION]) {
        expect(pattern.test(q), `sample ${i} question matches ${pattern}`).toBe(false);
      }
    }
  });

  it("has declarative, gradeable references", () => {
    for (const [i, sample] of testDataset.entries()) {
      const r = sample.reference ?? "";
      expect(words(r), `sample ${i} reference length`).toBeGreaterThanOrEqual(REFERENCE_WORDS[0]);
      expect(words(r), `sample ${i} reference length`).toBeLessThanOrEqual(REFERENCE_WORDS[1]);
      expect(r.trim(), `sample ${i} reference padding`).toBe(r);
      for (const pattern of BANNED) {
        expect(pattern.test(r), `sample ${i} reference matches ${pattern}`).toBe(false);
      }
    }
  });

  it("has no duplicate or near-duplicate samples", () => {
    const sets = testDataset.map((s) => tokens(`${s.question} ${s.reference}`));
    for (let i = 0; i < testDataset.length; i++) {
      for (let j = i + 1; j < testDataset.length; j++) {
        const overlap = jaccard(sets[i], sets[j]);
        expect(overlap, `samples ${i} and ${j} overlap ${overlap.toFixed(2)}`).toBeLessThan(0.5);
      }
    }
  });
});
