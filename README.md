# LangGraph Research Agents (Modern Features)

This project is a TypeScript-based implementation of a multi-agent research system using **LangGraph**. It demonstrates modern LangGraph features like `ToolNode`, structured output, and persistent memory.

## Overview

The application uses **LangGraph** to orchestrate a research workflow:
1.  **Supervisor Agent**: Routes the task to the appropriate specialist agent.
2.  **Research Agent**: Analyzes the user's topic and decides which search queries to execute using the `web_search` tool (powered by **Tavily**) and long-term memory (powered by **LanceDB**).
3.  **Analyst Agent**: Synthesizes the search results into a structured JSON analysis.
4.  **Fact-Checker Agent**: Verifies claims against the retrieved research.
5.  **Writer Agent**: Produces the final grounded report.

## Example Output

**Input:** `"What is LangGraph and how does it differ from LangChain?"`

**Agent trace:**
```
[supervisor]  → routes to researchAgent
[research]    → web_search("LangGraph vs LangChain") via Tavily
               → queryMemory (LanceDB, no prior context)
[analyst]     → synthesizes 3 results into structured JSON
[fact-checker]→ verifies 4 claims against retrieved context
[writer]      → produces final grounded report
```

**Evaluation.** The RAGAS suite is opt-in: `yarn eval` needs a live OpenAI-compatible
provider and the Python `.venv` behind `ragas/evaluate.py` (see [`ragas/README.md`](./ragas/README.md)).
Its output (`evaluation-report.json`) is a local run artifact and is not committed — scores vary
with the provider, model and judge, so a committed snapshot would go stale.

For committed, reproducible evidence see
[`experiments/results/final/summary.md`](./experiments/results/final/summary.md) — a per-node
model/effort matrix produced by the deterministic grader in `experiments/grade.ts` (no judge,
no network) — and [`experiments/README.md`](./experiments/README.md) for the harness itself.

## Prerequisites

- Node.js 18+
- Yarn 4 (node-modules linker)
- Any OpenAI-compatible API for chat (tool calling required) and embeddings
- Tavily API key

## Setup

1. Navigate to the project directory:
   ```bash
   cd agent-langgraph-typescript
   ```

2. Install dependencies:
   ```bash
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

### Development mode:
```bash
yarn dev            # LangGraph dev server on :2024
```

### Production build:
```bash
yarn build
yarn start "what is LangGraph?"   # remote CLI client, needs `yarn dev` running
```

### Terminal UI (Ink):
```bash
yarn build:ui
yarn ui
```

### Run RAGAS Evaluation:
```bash
yarn eval
```

## Testing

```bash
yarn tsc --noEmit        # type-check
yarn test                # unit tests, no network
yarn test:integration    # RAGAS end-to-end (RAGAS_E2E=1, real APIs + Python venv)
```

`yarn test` type-checks nothing — it runs the LanceDB memory store test; the
RAGAS suite is skipped unless `RAGAS_E2E=1`, and that path needs a live
provider plus `.venv` — see [`ragas/README.md`](./ragas/README.md).

## Project Structure

- `src/graph.ts`: Workflow definition with nodes and conditional edges, SQLite checkpointer.
- `src/state.ts`: State definition using `Annotation.Root`, plus attempt counters that cap the supervisor loop.
- `src/index.ts`: Remote CLI client — streams a run from the local `yarn dev` server (`:2024`).
- `src/cli.tsx` + `src/app.tsx`, `src/components/`, `src/hooks/`: Ink terminal UI over the same graph.
- `src/nodes/`: Agent implementations (`supervisor`, `researchAgent`, `analystAgent`, `factCheckerAgent`, `writerAgent`).
- `src/tools/`: Tool definitions (`webSearch`, `queryMemory`, `saveMemory`, `ragasEvaluation`).
- `src/lib/memory.ts`: Direct LanceDB store (cosine distance) with embeddings from `EMBEDDINGS_*`; table vector length follows the first embedding model used.
- `src/config.ts`: model ids, `GRAPH_CONFIG` (per-run recursion limit), RAGAS defaults; endpoints resolve lazily from env.
- `src/schemas/`: Zod schemas for structured output.
- `src/run-evaluation.ts` + `ragas/evaluate.py`: `yarn eval` runner and its Python RAGAS backend.

## Core Technologies

- **LangGraph (@langchain/langgraph)**: Orchestration framework.
- **LangChain (@langchain/openai, @langchain/core)**: Used for LLM interaction and message schemas.
- **Tavily (@langchain/tavily)**: Used for real-time web search.
- **LLM provider**: any OpenAI-compatible endpoint — agents and the RAGAS judge are configured entirely through `LLM_*` / `EVAL_*` env vars, embeddings through `EMBEDDINGS_*`.
- **LanceDB**: Local vector database for long-term memory.
- **SQLite**: Durable graph checkpoints (`data/checkpoints.sqlite`).
- **Yarn 4 (node-modules linker)**: Dependency management.
