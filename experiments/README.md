# Per-node experiment harness

Isolated cells for `writerAgent`, `analystAgent`, `researchAssessor`, `factCheckerAgent` and
`researchAgent`: one node, one model, one reasoning effort, one fixture suite. No graph, no
supervisor, no Tavily, no RAGAS.

```
experiments/
  run-node.ts      CLI: run one cell, one JSONL line per case
  grade.ts         deterministic grader → results/sweep.json + sweep.md
  graph-probe.ts   full-graph probe, 3 configs → results/graph/runs.json
  prices.json      $/1M tokens (models.dev, cross-checked with OpenRouter)
  fixtures/        writer · analyst · assessor · factChecker · researchAgent
                   (+ independent ground truth inside each fixture)
  runs/            *.jsonl cells — git-ignored local scratch
  results/final/   the committed matrix: cells, summary.md, analysis
  results/graph/   the committed cost model of a real graph run
  report/          make-report.mjs → report.html; report.png is a headless 1200px screenshot of
                   it, report-hero.png is the top 1200×865 crop embedded in the main README
```

## Run a cell

One process = one `(node, model, effort)` cell. `run-node.ts` sets `LLM_MODEL`,
`LLM_REASONING_EFFORT` and `EXPERIMENT_MODE=1` **before** dynamically importing the node, so the
`ChatOpenAI` singleton in `src/llm.ts` is built for that cell and nothing leaks between cells.

```bash
# writer, low effort, 14 cases
npx tsx experiments/run-node.ts \
  --node writer --fixture experiments/fixtures/writer.json \
  --model ocg/deepseek-v4.1-flash --effort low \
  --out experiments/runs/writer-flash-low.jsonl

# analyst (structured output through function calling)
npx tsx experiments/run-node.ts \
  --node analyst --fixture experiments/fixtures/analyst.json \
  --model ocg/deepseek-v4.1-flash --effort high \
  --out experiments/runs/analyst-flash-high.jsonl

# fact checker: 6 material drifts + 6 faithful rewrites
npx tsx experiments/run-node.ts \
  --node factChecker --fixture experiments/fixtures/factChecker.json \
  --model ocg/deepseek-v4.1-flash --effort low \
  --out experiments/runs/factChecker-flash-low.jsonl

# research agent: tool CHOICE only, tools are never executed here
npx tsx experiments/run-node.ts \
  --node researchAgent --fixture experiments/fixtures/researchAgent.json \
  --model ocg/deepseek-v4.1-flash --effort high \
  --out experiments/runs/researchAgent-flash-high.jsonl

# assessor (direct vs full routing)
npx tsx experiments/run-node.ts \
  --node assessor --fixture experiments/fixtures/assessor.json \
  --model ocg/deepseek-v4.1-flash \
  --out experiments/runs/assessor-flash-default.jsonl
```

`--effort off|none` (or omitting it) drops `LLM_REASONING_EFFORT` entirely. The run file is
truncated at start, so re-running into the same path replaces the cell. A failing case is recorded
with `ok:false` and the batch continues; the exit code is non-zero only when every case failed.

### What each node is given

| node | state passed | recorded output |
|---|---|---|
| writer | `researchData`, `synthesis`, `userInput` | `finalReport` (string) |
| analyst | `researchData` | `synthesis` (structured) |
| assessor | `researchData`, `userInput` | `mode`, `verificationStatus` |
| factChecker | `researchData`, `finalReport` | `verificationStatus`, `factCheckReport` |
| researchAgent | `messages`, `userInput` | last AIMessage's `tool_calls` |

`researchAgent` fixture cases may carry a `messages` history (`human` / `ai` with `tool_calls` /
`tool`); the runner rebuilds real `HumanMessage`/`AIMessage`/`ToolMessage` objects, so multi-turn
tool-choice scenarios replay without executing anything.

### Arbitrary request-body fields

`LLM_EXTRA_BODY` is merged into the request body (JSON object). This is the escape hatch for
provider-specific knobs:

```bash
LLM_EXTRA_BODY='{"thinking":{"type":"disabled"}}' npx tsx experiments/run-node.ts ... --effort off
```

`LLM_REASONING_EFFORT` is sent as `reasoning_effort`, via `modelKwargs` rather than the typed
`reasoningEffort` option: `@langchain/openai` 1.8.6 only forwards that option for model ids its own
`isReasoningModel()` recognises, so gateway ids like `ocg/…` silently drop it. Verified against a
local echo server: the body carries `reasoning_effort` plus every `LLM_EXTRA_BODY` key.

## Full-graph probe and report

```bash
npx tsx experiments/graph-probe.ts        # 3 configs, one fresh process each → results/graph/runs.json
node experiments/report/make-report.mjs   # final/cells.json + graph runs → report/report.html
# the two committed PNGs are rendered from that HTML, 1200px wide:
#   headless screenshot → report/report.png (1200×4460)
#   magick report.png -crop 1200x865+0+0 +repage → report/report-hero.png (README hero)
```

`graph-probe.ts` runs the real graph on test-dataset question #3 (ReAct) with
`EXPERIMENT_MODE=1`; `src/llm.ts` attributes every LLM call to its LangGraph node via
`langgraph_node` metadata. `make-report.mjs` is zero-dependency and writes a self-contained
HTML page with inline SVG (scatter + Pareto, effort slopes, per-node cost split). Cost model
and caveats: `results/graph/cost-model.md`.

## Verify the committed matrix

```bash
yarn exp:verify     # no network, no fixture runs
```

Re-derives every figure the README quotes — per-node best cells, the winner mix per the rule above,
the suite total — from `results/final/cells.json`, and re-hashes `fixtures.sha256`. A changed
fixture fails; a changed harness (`run-node.ts`, `grade.ts`, `prices.json`) only warns, because
editing the grader cannot change a result already scored. CI runs it on every push.

## Grade

```bash
npx tsx experiments/grade.ts                       # all of experiments/runs/
npx tsx experiments/grade.ts --runs experiments/runs --out experiments/results/sweep.json
```

Deterministic only — no LLM judge, no network. One row per cell:

```
| node | model | effort | n | validity | bounds | quality | in | out | reasoning | cost $ | p50 ms |
```

A second table follows with `quality variance`, `falsePass` and `falseFlag` per cell. `results/sweep.json`
holds the same cells plus every per-case check (`missed` facts, forbidden number hits, invented
numbers, word count, schema errors, expected/actual mode, first tool, verdict vs label).

## Metric definitions

| metric | definition |
|---|---|
| **validity** | share of cases whose output is structurally usable and asserts nothing forbidden: non-empty, no forbidden number, required gap acknowledged, required source conflict acknowledged, no fabricated latency figure (writer); zod `ResearchSummarySchema` passes, insight count inside the fixture bound, no forbidden number (analyst); `mode` answered and `verificationStatus` consistent with it (assessor); a `verified`/`failed` verdict (factChecker); a tool-call array whose args carry a non-empty string (researchAgent). |
| **bounds** | share of cases inside the fixture word bounds. Reported, not gated — a correct 15-word answer is still correct; the bound exists to catch stubs and bloat. |
| **quality** | weighted ground-truth coverage, minus fabrication: `Σ weight(matched facts) / Σ weight(all facts + conflict flag)`, then `− 0.15` per distinct forbidden number asserted, floored at 0. Fact `weight` defaults to 1, so an unweighted fixture is plain counting. Assessor quality is mode accuracy (0/1); factChecker quality is 1 for a correct verdict, 0.5 if a flagged defect misses the drifted claim, 0 if the verdict is wrong; researchAgent quality is 0.6 correct first tool + 0.2 no forbidden tool + 0.2 valid args. |
| **quality variance** | population variance of per-case quality inside one cell. `0.000` means the cell is saturated — the suite cannot discriminate. |
| **falsePass / falseFlag** | factChecker only: defects judged `verified`, and faithful reports judged `failed`. |
| **in / out / reasoning** | summed `usage_metadata` over every LLM call in the case (structured-output retries count twice). `reasoning` is `output_token_details.reasoning`. |
| **cost $** | `in·priceIn + (out − reasoning + reasoning)·priceOut`, i.e. reasoning bills at the output rate. Base prices are DeepSeek off-peak; `sweep.json` also carries `costPeakUSD` at the ×2 peak rate. |
| **p50 ms** | median wall-clock per case, node call only (build state → node returns). |

## Fixtures and their ground truth

Every expectation is authored independently of the model and is checkable by reading the fixture:

- `facts` — `{id, any: [...], all?: [...], weight?}`: matched when one accepted surface form appears
  and every `all` token does. `all` is how a fact split across three snippets is required without
  appearing verbatim anywhere; `weight` makes quality graded instead of binary.
- `forbiddenNumbers` — numbers the output must not assert: either absent from the research
  (fabrication) or present only as irrelevant distractors. Each hit also costs 0.15 quality.
- `conflictFlag` — `{any?, regex?, weight?}`: the reply must name the source disagreement. It is
  scored as one more weighted fact, so case (b) cannot be aced by silently picking a side.
- `requireGap` / `gapAny` — the research does not contain the answer; the reply must say so.
- `requireConflict` / `conflictAny` — validity gate for contradictions (kept for the original cases).
- `forbidLatencyFigure` — the trap case: any `N ms` claim is invented because no benchmark exists.
- `minInsights` / `maxInsights`, `minWords` / `maxWords` — shape bounds.
- `expectedVerified`, `defectType`, `defectAnchor` — factChecker label, the drift class, and a token
  the flagged claim (or its correction) must contain.
- `expectedFirstTool` (`"(none)"` = answer without calling), `forbidTools` — researchAgent.

Numbers absent from the research are still *reported* as `invented` for inspection but do not fail
a case by default: legitimate derivations (`"peak hours double"` → `$0.30`) would otherwise be
punished. Hard numeric gates are the fixture's declared `forbiddenNumbers`.

## Current findings

The committed matrix — 45 cells, 135 runs, $0.7863 — is
[`results/final/summary.md`](./results/final/summary.md); `run-node.ts` + `grade.ts` over the
fixtures below regenerate it. Findings:

- Saturation is gone for analyst, factChecker and researchAgent; writer still saturates at `low`
  (14/14 correct) and scores *lower* at `high` (0.90), which is sampling noise, not an effort
  effect. The writer's remaining failures are relevance, not arithmetic: it drags irrelevant
  distractor numbers into the report (`w12`) and drops the comparison rates when a question asks
  for three (`w14`).
- Analyst validity is the weak axis: it pads thin research (`a3`) and copies every distractor
  number it can see (`a7`). On `a8` neither effort names the throughput disagreement — both report
  `1,200` and `900` and then pick the vendor number, so the weighted conflict flag is lost twice.
- factChecker is 11/12 at both efforts, and the single miss is the same at both: it false-flags the
  *true addition* (`fc11`), i.e. it treats a correct inference as unverifiable. No false passes on
  any of the six drift types (number, date, role, period, scale, negation).
- researchAgent picks the right first tool 4/6 at `high` and 5/6 at `low`. The one real failure is
  `r4`: after a fresh web result it searches again instead of calling `save_to_memory`, at both
  efforts. `r3` splits by effort — `low` answers from the memory hit, `high` goes back to the web
  for an answer it already has.
- `reasoning_effort` still shows no consistent quality effect on this route; reasoning tokens move
  (`analyst` 504 → 685) but quality does not. `thinking:{type:"disabled"}` does work
  (reasoning tokens → 0), so the body is forwarded — the effort field itself is ignored upstream.

Do not run `yarn eval` from this harness; it executes the full graph plus RAGAS.
