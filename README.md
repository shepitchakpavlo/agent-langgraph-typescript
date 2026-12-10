![ci](https://github.com/shepitchakpavlo/agent-langgraph-typescript/actions/workflows/ci.yml/badge.svg)

# LangGraph Research Agents (Modern Features)

A multi-agent research system in TypeScript. A deterministic supervisor routes a question through
research (Tavily + LanceDB memory), analysis, writing and fact-checking — and a run that cannot
produce a verified report says so instead of pretending it did.

**What it demonstrates:** a LangGraph `StateGraph` with `ToolNode`, structured output via forced
function calling, SQLite-durable threads, direct LanceDB vector memory, per-node model/effort
routing, and a reproducible quality/cost matrix scored by a deterministic grader rather than an
LLM judge.

```bash
yarn demo      # the real graph, scripted model + canned tools, no keys
```

```
1. supervisor       nextAgent, researcherAttempts
2. researchAgent    researchData
3. tools            —
...
18. finish           —
verification=verified · writer attempts 1 · researcher attempts 1 · 18 node updates
```

Then read: [Architecture](#architecture) · [Measured results](#measured-results) ·
[one unedited live run](docs/sample-run.md) · [what happens when a tool dies](docs/failure-mode.md).

## Overview

The application uses **LangGraph** to orchestrate a research workflow:
1.  **Supervisor Agent**: Routes the task to the appropriate specialist agent.
2.  **Research Agent**: Analyzes the user's topic and decides which search queries to execute using the `web_search` tool (powered by **Tavily**) and long-term memory (powered by **LanceDB**).
3.  **Analyst Agent**: Synthesizes the search results into a structured JSON analysis.
4.  **Fact-Checker Agent**: Verifies claims against the retrieved research.
5.  **Writer Agent**: Produces the final grounded report.
6.  **Research Assessor**: Decides whether the question needs the full pipeline or a direct answer.
7.  **Finish**: Asserts a report exists before the graph exits.

## Demo

![yarn demo — the graph trace and the report](docs/demo.gif)

`yarn demo` runs the real graph with no keys: `DEMO_MODE=1` swaps the model for a scripted
client and the tools for canned results, so the supervisor table, the research tool loop, the
attempt caps and `requireFinalReport` all execute (`src/lib/demo.ts`). The report text itself is
canned — for a run against a live provider see [`docs/sample-run.md`](docs/sample-run.md), and for
a run where the search key was over quota see [`docs/failure-mode.md`](docs/failure-mode.md).
Re-record the GIF with `vhs docs/demo.tape`.

## Architecture

```mermaid
graph TD
    START([START]) --> supervisor[supervisor]
    supervisor -->|nextAgent| researchAgent[researchAgent]
    supervisor -->|nextAgent| analystAgent[analystAgent]
    supervisor -->|nextAgent| factCheckerAgent[factCheckerAgent]
    supervisor -->|nextAgent| writerAgent[writerAgent]
    supervisor -->|nextAgent| researchAssessor[researchAssessor]
    supervisor -->|FINISH| finish[finish]
    researchAgent -->|tool calls| tools["tools / ToolNode"]
    researchAgent -->|no tool calls| supervisor
    tools --> researchAgent
    analystAgent --> supervisor
    factCheckerAgent --> supervisor
    writerAgent --> supervisor
    researchAssessor --> supervisor
    finish --> END([END])
```

The supervisor is a state table, not a model: it reads `finalReport`, `verificationStatus`,
`mode` and the attempt counters and returns the next node. `researchAgent` loops through
`tools` until it answers without a tool call; every other agent returns to the supervisor.

## Design decisions

**Supervisor is a state → node table, not an LLM router.** Rejected: an LLM router. Working
from prose rules it invented routing rules the prompt never gave and exited with no report; the
same state also routed differently across runs. Ambiguity is now confined to `researchAssessor`,
and attempt caps live in state, incremented on dispatch — the exact place they are checked.

**Structured output runs through forced function calling.** Rejected: the `jsonSchema` response
format. Some OpenAI-compatible gateways return empty content for it; tool calling is the
reliable path. Validation failures retry before the node fails.

**LanceDB is accessed directly.** Rejected: `@langchain/community`'s vectorstore. That package
is sunset, so `src/lib/memory.ts` is a minimal store over the `@lancedb/lancedb` client with
cosine distance and embeddings from `EMBEDDINGS_*`.

**Model, effort and temperature are per node and resolved at call time.** Rejected: one global
model. The measured optimum differs per node, so per-node keys such as `LLM_MODEL_WRITER_AGENT`,
`LLM_REASONING_EFFORT_WRITER_AGENT` and `LLM_TEMPERATURE_WRITER_AGENT` override the `LLM_*`
fallback; env is read on every call so tests and experiment cells can swap it.

**A run that ends without a report is a bug, not a bad answer.** Rejected: substituting a
placeholder. `requireFinalReport` throws on an empty `finalReport`, and `FINISH` is a node rather
than a bare edge, so the exit is asserted instead of assumed.

**Metrics are reported, not imputed.** In the report a missing metric renders as `—`, never
`0.0`. Cost is list price with the cache-read discount ignored, so quoted cost is an upper bound;
p50 is the median node-call wall time, not a pipeline number.

## Measured results

![Per-node quality vs cost, with the recommended mix](experiments/report/report-hero.png)

*Quality vs mean cost per call for every cell, with the Pareto frontier per node. The full page
(effort slopes, latency, recommended mix, per-node cost split, winners, caveats) is
[`experiments/report/report.png`](experiments/report/report.png) — interactive
[`report.html`](experiments/report/report.html), data
[`cells.json`](experiments/results/final/cells.json).*

Fixture suites carry independently authored ground truth and are scored by a deterministic grader:
no LLM judge, no network. The final matrix is 45 cells (9 model/effort combinations × 5 nodes),
each run 3 times — 135 runs — at $0.7863 total list cost.

| node | best cell | quality | validity | cost $ |
|---|---|---|---|---|
| writer | ocg/deepseek-v4.1-flash · high | 0.983 ± 0.020 | 95% ± 4% | $0.00764 |
| analyst | ocg/deepseek-v4.1-flash · none | 0.919 ± 0.045 | 67% ± 5% | $0.00792 |
| assessor | ocg/qwen3.8-flash · high | 0.750 ± 0.000 | 100% ± 0% | $0.00447 |
| factChecker | ocg/glm-5.3-flash · xhigh | 1.000 ± 0.000 | 100% ± 0% | $0.00664 |
| researchAgent | ocg/glm-5.3-flash · minimal | 0.833 ± 0.058 | 100% ± 0% | $0.00313 |

The table is the best-quality cell per node — five of the 45. Mean ± sd is across the three
independent reps.

Quality is weighted ground-truth coverage; validity is the share of cases structurally usable and
asserting nothing forbidden.

Winner rule: cheapest cell within 0.03 quality of the node's best and validity ≥ 0.9; if none
qualifies, best validity. Analyst has no cell that meets both, so it falls back to best validity.
The winners (the mix `.env.example` ships) are `researchAgent` mimo-v2.6-flash/low, `assessor`
qwen3.8-flash/high, `analyst` glm-5.3-flash/minimal, `writer` mimo-v2.6-flash/low, `factChecker`
glm-5.3-flash/minimal.

Full matrix and per-case checks: [`experiments/results/final/summary.md`](./experiments/results/final/summary.md).
Harness, metric definitions and fixtures: [`experiments/README.md`](./experiments/README.md).

## Limitations

- Writer failures are relevance, not arithmetic: it drags irrelevant distractor numbers into the
  report (`w12`) and drops the comparison rates when a question asks for three (`w14`).
- Analyst validity is the weak axis: it pads thin research (`a3`), copies distractor numbers
  (`a7`), and its highest-quality cell scores 0.919 at 67% validity.
- The fact-checker's single miss is a false flag — it treats a correct inference as unverifiable
  (`fc11`); it produced no false passes across the six drift types.
- `reasoning_effort` shows no consistent quality effect on this route: reasoning tokens move,
  quality does not.

Source for all four: [`experiments/README.md`](./experiments/README.md).

## Retrieval quality (RAGAS)

The matrix above scores model choice. This scores the whole pipeline on 40 independently authored
questions, against hand-written reference answers, with a live provider
(`env -u PYTHONPATH yarn eval`):

| metric | score | |
|---|---|---|
| faithfulness | 0.683 | ⚠️ |
| answer_relevancy | 0.630 | ⚠️ |
| context_precision | 0.571 | ⚠️ |
| context_recall | 0.210 | ❌ |
| **overall** | **0.524** | |

40/40 runs produced an answer (30 verified, 7 skipped by the `direct` path, 3 unverified), mean
graph latency 32.2 s across the 35 fresh runs — the other 5 were cache hits and report no timing.
The honest reading: **the answers are mostly supported by the retrieved context, but the retrieval
misses required facts** — recall 0.21 says roughly four in five reference facts never make it into
the context window. `web_search` takes Tavily's top five results and `query_memory` returns three
neighbours; nothing reranks, reformulates the query, or expands on low recall. The one existing
recovery path is bounded and different: a fact-check that finds only *missing* claims sends the
researcher back for new research (up to three attempts). That is the next real improvement, not a
model swap.

Raw per-sample scores, including every question, answer and retrieved context:
[`docs/eval/ragas-2026-12-10.json`](docs/eval/ragas-2026-12-10.json) — a copy of the
`evaluation-report.json` that `yarn eval` writes at the repo root (that file is git-ignored, so
re-running the evaluation does not update the committed snapshot; copy it here with a new date).

## Example Output

**Input:** `"What is LangGraph and how does it differ from LangChain?"`

**Agent trace** (illustrative — shapes, not counts):
```
[supervisor]  → routes to researchAgent
[research]    → web_search("LangGraph vs LangChain") via Tavily
               → queryMemory (LanceDB, no prior context)
[analyst]     → synthesizes the results into structured JSON
[fact-checker]→ verifies each claim against retrieved context
[writer]      → produces final grounded report
```

A full unedited run: [📄 docs/sample-run.md](docs/sample-run.md)

**Evaluation.** The RAGAS suite is opt-in: `yarn eval` needs a live OpenAI-compatible
provider and the Python `.venv` behind `ragas/evaluate.py` (see [`ragas/README.md`](./ragas/README.md)).
Its output (`evaluation-report.json`) is a local run artifact and is not committed — scores vary
with the provider, model and judge, so a committed snapshot would go stale.

For committed, reproducible evidence see
[`experiments/results/final/summary.md`](./experiments/results/final/summary.md) — a per-node
model/effort matrix produced by the deterministic grader in `experiments/grade.ts` (no judge,
no network) — and [`experiments/README.md`](./experiments/README.md) for the harness itself.

## Prerequisites

- Node.js 22+ (Node 20 reached end-of-life in April 2026)
- Yarn 4 (node-modules linker)
- Any OpenAI-compatible API for chat (tool calling required) and embeddings
- Tavily API key

Or nothing at all: `docker build -t langgraph-research .` then
`docker run --rm -e DEMO_MODE=1 langgraph-research` (no keys needed).

## Setup

1. Navigate to the project directory:
   ```bash
   cd agent-langgraph-typescript
   ```

2. Enable Yarn 4 and install dependencies (Node does not ship it on `PATH`):
   ```bash
   corepack enable
   yarn install
   ```

3. Configure environment variables in `.env` (copy from `.env.example`):
   ```env
   LLM_BASE_URL=https://api.openai.com/v1
   LLM_API_KEY=your_api_key
   LLM_MODEL=your-chat-model
   EMBEDDINGS_MODEL=your-embedding-model
   TAVILY_API_KEY=your_tavily_key
   ```

## Running the Application

### No keys needed (scripted demo):
```bash
yarn demo              # the real graph, canned model + tool results
yarn demo "what is LangGraph?"
```
`DEMO_MODE=1` swaps `getLlm` for a scripted client and the `ToolNode` tools for canned
results (`src/lib/demo.ts`), so the supervisor, the research tool loop, the attempt caps and
`requireFinalReport` all execute with no provider, no Tavily and no LanceDB.

### Development mode:
```bash
yarn dev            # LangGraph dev server on :2024 (LangGraph Studio, checkpoints in .langgraph_api)
```

### Production build:
```bash
yarn build
yarn start "what is LangGraph?"   # runs the compiled graph in this process — no dev server
```

`yarn start` builds nothing and needs no dev server or LangGraph SDK round-trip: it imports the
compiled graph, streams `updates`, prints the trace and then the report, and exits non-zero if no
report was produced. It still runs the real graph, so it calls the configured provider and Tavily
unless `DEMO_MODE=1` swaps in the scripted model.

### Docker (no local toolchain):
```bash
docker build -t langgraph-research .
docker run --rm -e DEMO_MODE=1 langgraph-research                     # scripted demo, no keys
docker run --rm --env-file .env langgraph-research "what is LangGraph?"  # live provider
```

### Terminal UI (Ink):
```bash
yarn build:ui
yarn dev            # the UI streams from the dev server, so this must be running
yarn ui "your question"
```

### Run RAGAS Evaluation:
```bash
yarn eval
```

## Testing

```bash
yarn tsc --noEmit        # type-check
yarn test                # unit tests, no network
yarn exp:verify          # re-derives every README figure from the committed matrix
yarn test:integration    # RAGAS end-to-end (RAGAS_E2E=1, real APIs + Python venv)
```

`yarn test` runs the unit suite offline, in about a second: the supervisor routing table, the
compiled-graph smoke test (direct and full path), the Tavily error and cache mapping, the LanceDB
store and the RAGAS adapter. The RAGAS end-to-end tests are skipped unless `RAGAS_E2E=1`, and that
path needs a live provider plus `.venv` — see [`ragas/README.md`](ragas/README.md).

CI runs `yarn install --immutable`, `yarn lint`, `yarn tsc --noEmit`, `yarn build:ui`, `yarn test`,
`yarn demo` (the real graph on the scripted model), `yarn exp:verify` and a full transitive
production audit (`yarn npm audit --environment production --all --recursive --severity high`), so
the numbers in this README and the dependency tree are asserted on every push rather than trusted.

`yarn exp:verify` also warns when the harness has drifted from the matrix; editing the grader
cannot change a result that was already scored. The hard gate is the fixture hashes and every
figure quoted here — a changed fixture fails the check.

## Project Structure

- `src/graph.ts`: Workflow definition with nodes and conditional edges, SQLite checkpointer.
- `src/state.ts`: State definition using `Annotation.Root`, plus attempt counters that cap the supervisor loop.
- `src/index.ts`: `yarn start` — runs the compiled graph in-process, prints the trace and asserts a report.
- `src/demo.ts` + `src/lib/demo.ts`: `yarn demo` — the same graph with a scripted model and canned tools, no keys.
- `src/cli.tsx` + `src/app.tsx`, `src/components/`, `src/hooks/`: Ink terminal UI; streams from the `yarn dev` server.
- `src/nodes/`: Agent implementations (`supervisor`, `researchAgent`, `researchAssessor`, `analystAgent`, `factCheckerAgent`, `writerAgent`, `finish`).
- `src/tools/`: Tool definitions (`webSearch`, `queryMemory`, `saveMemory`, `ragasEvaluation`); `webSearch` calls Tavily over plain `fetch`, so a bad key is a one-line error instead of a dumped `Response`.
- `src/lib/memory.ts`: Direct LanceDB store (cosine distance) with embeddings from `EMBEDDINGS_*`; table vector length follows the first embedding model used.
- `src/lib/log.ts`: one narration channel; `LOG_LEVEL=silent|error|info|debug`.
- `src/config.ts`: model ids, `GRAPH_CONFIG` (per-run recursion limit), RAGAS defaults; endpoints resolve lazily from env.
- `src/schemas/`: Zod schemas for structured output.
- `src/run-evaluation.ts` + `ragas/evaluate.py`: `yarn eval` runner and its Python RAGAS backend.
- `experiments/`: the per-node harness (`run-node.ts`, `grade.ts`, `verify-matrix.ts`) and the committed matrix it produced.

## Core Technologies

- **LangGraph (@langchain/langgraph)**: Orchestration framework.
- **LangChain (@langchain/openai, @langchain/core)**: Used for LLM interaction and message schemas.
- **Tavily (HTTP API)**: Real-time web search, called directly — no wrapper dependency.
- **LLM provider**: any OpenAI-compatible endpoint — agents and the RAGAS judge are configured entirely through `LLM_*` / `EVAL_*` env vars, embeddings through `EMBEDDINGS_*`.
- **LanceDB**: Local vector database for long-term memory.
- **SQLite**: Durable graph checkpoints (`data/checkpoints.sqlite`).
- **Yarn 4 (node-modules linker)**: Dependency management.
- **Docker**: optional one-command run (`Dockerfile`).

## License

MIT — see [`LICENSE`](LICENSE).

## Author

Pavlo Shepitchak — [github.com/shepitchakpavlo](https://github.com/shepitchakpavlo).
