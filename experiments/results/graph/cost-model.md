# Graph cost model — measured on a real graph run

Generated 2026-12-07T12:37:35.499Z. Question: test-dataset #3 (ReAct) — *How does the ReAct pattern work in AI agents?*

Recorded runs total **$0.0114** (all attempts, including the discarded probe, the failed mimo attempt and its retry: **~$0.0257**; cap $1.00), 3 fresh processes (one per config), 8-min abort per run. Per-node attribution comes from `langgraph_node` metadata captured in `handleChatModelStart` (`src/llm.ts`), so every LLM call is charged to the node that issued it.

## Runs

| config | model / effort | mode | verification | wall | LLM calls | in | out | reasoning | $/query | report chars |
|---|---|---|---|---|---|---|---|---|---|---|
| a | deepseek-v4.1-flash / high | full | verified | 33.5 s | 6 | 27,734 | 1,927 | 433 | $0.005316 | 1,002 |
| b | mimo-v2.6-flash / low | direct | skipped | 29.2 s | 4 | 22,945 | 698 | 87 | $0.003408 | 1,178 |
| c | glm-5.3-flash / minimal | direct | skipped | 7.6 s | 4 | 16,422 | 442 | 3 | $0.002684 | 859 |

Mean cost per query **$0.003803**; total 67,101 input / 3,067 output tokens. Tool errors: none — Tavily and LanceDB both returned in every run.

## Per-node breakdown

| config | node | calls | in | out | reasoning | llm ms | node wall ms | cost | share |
|---|---|---|---|---|---|---|---|---|---|
| a | supervisor | 0 | 0 | 0 | 0 | 0 | 68 | $0.000000 | 0.0% |
| a | researchAgent | 2 | 7,910 | 311 | 18 | 5,156 | 5,189 | $0.001373 | 25.8% |
| a | tools | 0 | 0 | 0 | 0 | 0 | 139 | $0.000000 | 0.0% |
| a | researchAssessor | 1 | 4,165 | 225 | 144 | 4,098 | 4,120 | $0.000760 | 14.3% |
| a | analystAgent | 1 | 5,298 | 833 | 24 | 12,051 | 12,062 | $0.001295 | 24.3% |
| a | writerAgent | 1 | 5,854 | 341 | 87 | 6,500 | 6,510 | $0.001083 | 20.4% |
| a | factCheckerAgent | 1 | 4,507 | 217 | 160 | 5,421 | 5,439 | $0.000806 | 15.2% |
| a | finish | 0 | 0 | 0 | 0 | 0 | 3 | $0.000000 | 0.0% |
| b | supervisor | 0 | 0 | 0 | 0 | 0 | 48 | $0.000000 | 0.0% |
| b | researchAgent | 2 | 9,329 | 318 | 37 | 14,736 | 14,780 | $0.001395 | 40.9% |
| b | tools | 0 | 0 | 0 | 0 | 0 | 1,673 | $0.000000 | 0.0% |
| b | researchAssessor | 1 | 4,962 | 56 | 17 | 3,097 | 3,111 | $0.000710 | 20.8% |
| b | writerAgent | 1 | 8,654 | 324 | 33 | 9,528 | 9,538 | $0.001302 | 38.2% |
| b | finish | 0 | 0 | 0 | 0 | 0 | 2 | $0.000000 | 0.0% |
| c | supervisor | 0 | 0 | 0 | 0 | 0 | 45 | $0.000000 | 0.0% |
| c | researchAgent | 2 | 7,537 | 192 | 3 | 3,006 | 3,033 | $0.001227 | 45.7% |
| c | tools | 0 | 0 | 0 | 0 | 0 | 99 | $0.000000 | 0.0% |
| c | researchAssessor | 1 | 4,000 | 31 | 0 | 658 | 682 | $0.000616 | 22.9% |
| c | writerAgent | 1 | 4,885 | 219 | 0 | 3,693 | 3,698 | $0.000842 | 31.4% |
| c | finish | 0 | 0 | 0 | 0 | 0 | 2 | $0.000000 | 0.0% |

Node wall time is the gap between streaming update chunks (sequential graph), so it includes scheduling and gateway queueing; `llm ms` is the sum of the node's own model calls.

## Token split (all 3 runs)

| node | in | % in | out | % out | reasoning | % of node out |
|---|---|---|---|---|---|---|
| researchAgent | 24,776 | 36.9% | 821 | 26.8% | 58 | 7.1% |
| writerAgent | 19,393 | 28.9% | 884 | 28.8% | 120 | 13.6% |
| researchAssessor | 13,127 | 19.6% | 312 | 10.2% | 161 | 51.6% |
| analystAgent | 5,298 | 7.9% | 833 | 27.2% | 24 | 2.9% |
| factCheckerAgent | 4,507 | 6.7% | 217 | 7.1% | 160 | 73.7% |
| **total** | **67,101** | 100% | **3,067** | 100% | **523** | 17.1% |

Input dominates: the research loop alone is 29–46% of all input tokens because it re-sends the conversation on its second call. Reasoning tokens are 17.1% of output overall and bill at the output rate.

## Per-node call multipliers

| node | a (full) | b (direct) | c (direct) | why |
|---|---|---|---|---|
| researchAgent | 2 | 2 | 2 | 1 tool round + final answer (tool loop, capped at 3 dispatches) |
| tools | 1 | 1 | 1 | one ToolNode execution |
| researchAssessor | 1 | 1 | 1 | one routing decision |
| analystAgent | 1 | 0 | 0 | only on the full path |
| writerAgent | 1 | 1 | 1 | one write; no retries observed |
| factCheckerAgent | 1 | 0 | 0 | only on the full path |
| supervisor | 6 | 4 | 4 | deterministic routing step |
| finish | 1 | 1 | 1 | exit assertion |

Observed range: **researchAgent 2.0×** per query in every config (one `web_search` round, then a final answer), **writer 1.0×** (zero retries), **factChecker 1.0×** only when the assessor picks `full`. The supervisor's caps (3 researcher dispatches, 3 writer attempts) were never approached.

### Caveat: the assessor is not stable

The same ReAct question was routed `direct` in one run and `full` in another for config a, and config b failed its first attempt (null structured output from mimo) then passed on retry with `direct`. Mode selection, not token cost, is the biggest source of run-to-run variance; multipliers are therefore reported per observed path, not as a fixed pipeline shape.

## Isolation savings — estimate

Definition: **isolation ratio = (sum of one-call node costs) / (measured full-graph cost)** on the same question. A node that the graph called twice is charged once (its measured cost ÷ calls), which is what a node-level experiment would pay. Savings = 1 − ratio.

| config | isolation cost (1 call/node) | full graph | ratio | savings |
|---|---|---|---|---|
| a | $0.004630 | $0.005316 | 0.871 | 12.9% |
| b | $0.002710 | $0.003408 | 0.795 | 20.5% |
| c | $0.002071 | $0.002684 | 0.772 | 22.8% |
| **mean** | | | **0.813** | **18.7%** |

The graph pays about **19% more** than a one-call-per-node isolation harness. The entire gap is re-invocation: the research agent runs twice (tool loop) and the full path adds analyst + fact-checker. Per-node experiments avoid both by construction.

Assumptions (all material):

- one LLM call per node in isolation, same prompts and same question, no retries, no tool loop;
- `researchAgent` cost divided by its observed 2 calls; nodes with zero calls in a config are excluded from that config's isolation sum;
- excludes Tavily, embeddings/LanceDB and process startup cost; prices are gateway list prices, cache-read discount ignored;
- n = 1 per config, so this is a ratio estimate, not a confidence interval.

Cross-check against `matrix-v1` (different fixtures, smaller prompts, writer+analyst+assessor only): sum of per-case node costs is $0.00177 (a), $0.00141 (b), $0.00151 (c) — a ratio of ~0.33–0.55 to the graph. That is not comparable (it omits researchAgent/factChecker and uses 3k-token fixture prompts instead of the graph's 4–9k), so the measured same-question estimate above is the one to quote.

## Files

- `experiments/results/graph/runs.json` — raw per-run, per-node records.
- `experiments/results/graph/cost-model.md` — this document.
- `experiments/graph-probe.ts` — driver + child runner.
