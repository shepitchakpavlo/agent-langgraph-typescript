import { afterEach, describe, expect, it, vi } from "vitest";
import type { RagasEvaluationResults, RagasSample } from "./ragas/adapter";
import { mapScoresByIndex } from "./ragas/perSample";
import { type ScorableRun, scoreRuns } from "./ragas/scoreRuns";

// Scoring rows arrive from Python; these tests pin how they are matched back to
// graph runs, offline — a mock adapter that returns fewer/reordered rows used to
// be indistinguishable from a clean run.

const metric = (value: number) => ({ faithfulness: value, answer_relevancy: value });
const runs = [{ index: 0 }, { index: 1 }, { index: 2 }];

describe("mapScoresByIndex", () => {
  it("maps a complete response by each row's own index", () => {
    const { scored, unscored } = mapScoresByIndex(runs, [
      { index: 0, scores: metric(0.1) },
      { index: 1, scores: metric(0.2) },
      { index: 2, scores: metric(0.3) },
    ]);

    expect(scored.get(0)).toEqual(metric(0.1));
    expect(scored.get(2)).toEqual(metric(0.3));
    expect(unscored).toEqual([]);
  });

  it("keeps a short response from shifting scores onto the wrong run", () => {
    const { scored, unscored } = mapScoresByIndex(runs, [
      { index: 0, scores: metric(0.1) },
      { index: 1, scores: metric(0.2) },
    ]);

    expect(scored.get(0)).toEqual(metric(0.1));
    expect(scored.get(2)).toEqual({});
    // A run that produced an answer but got no scores is a scoring failure.
    expect(unscored).toEqual([2]);
  });

  it("follows a reordered response instead of the array position", () => {
    const { scored, unscored } = mapScoresByIndex(runs, [
      { index: 2, scores: metric(0.3) },
      { index: 0, scores: metric(0.1) },
      { index: 1, scores: metric(0.2) },
    ]);

    expect(scored.get(0)).toEqual(metric(0.1));
    expect(scored.get(1)).toEqual(metric(0.2));
    expect(scored.get(2)).toEqual(metric(0.3));
    expect(unscored).toEqual([]);
  });

  it("treats an empty scores object as unscored, not as a clean zero", () => {
    const { scored, unscored } = mapScoresByIndex(runs, [
      { index: 0, scores: metric(0.1) },
      { index: 1, scores: {} },
      { index: 2, scores: metric(0.3) },
    ]);

    expect(scored.get(1)).toEqual({});
    expect(unscored).toEqual([1]);
  });
});

// The full scoring path against a mock adapter: no Python, no network.
const evalRuns: ScorableRun[] = [0, 1, 2].map((index) => ({
  index,
  question: `q${index}`,
  answer: `a${index}`,
  context: [`c${index}`],
  reference: "",
}));

// Score encodes the sample it belongs to, so a misattribution is visible.
const row = (index: number): { index: number; scores: Record<string, number | null> } => ({
  index,
  scores: { faithfulness: index / 10 + 0.1 },
});

const results = (rows: { index: number; scores: Record<string, number | null> }[]) =>
  ({ metrics: {}, per_sample: rows }) as unknown as RagasEvaluationResults;

describe("scoreRuns", () => {
  const silence = [
    vi.spyOn(console, "log").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
    vi.spyOn(console, "error").mockImplementation(() => {}),
  ];

  afterEach(() => {
    for (const spy of silence) spy.mockClear();
  });

  it("records a complete batch by the rows' own indices", async () => {
    const adapter = {
      evaluate: async (samples: RagasSample[]) => results(samples.map((_, i) => row(i))),
    };

    const { scored, failed } = await scoreRuns(evalRuns, adapter);

    expect(scored.get(1)?.faithfulness).toBeCloseTo(0.2);
    expect(failed).toEqual([]);
  });

  it("flags a short response instead of reporting the run as clean", async () => {
    const adapter = { evaluate: async () => results([row(0), row(1)]) };

    const { scored, failed } = await scoreRuns(evalRuns, adapter);

    expect(scored.get(2)).toEqual({});
    expect(failed).toEqual([2]);
  });

  it("follows a reordered response, not the array position", async () => {
    const adapter = { evaluate: async () => results([row(2), row(0), row(1)]) };

    const { scored, failed } = await scoreRuns(evalRuns, adapter);

    expect(scored.get(0)?.faithfulness).toBeCloseTo(0.1);
    expect(scored.get(1)?.faithfulness).toBeCloseTo(0.2);
    expect(scored.get(2)?.faithfulness).toBeCloseTo(0.3);
    expect(failed).toEqual([]);
  });

  it("falls back to per-sample scoring when the batch throws", async () => {
    const adapter = {
      evaluate: async (samples: RagasSample[]) => {
        if (samples.length > 1) throw new Error("batch exploded");
        return results([row(0)]);
      },
    };

    const { scored, failed } = await scoreRuns(evalRuns, adapter);

    expect(scored.size).toBe(3);
    expect(failed).toEqual([]);
  });

  it("flags a per-sample response that carried no scores", async () => {
    const adapter = { evaluate: async () => results([{ index: 0, scores: {} }]) };

    const { scored, failed } = await scoreRuns([evalRuns[0]], adapter);

    expect(scored.get(0)).toEqual({});
    expect(failed).toEqual([0]);
  });
});
