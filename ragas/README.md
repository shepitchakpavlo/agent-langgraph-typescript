# RAGAS Adapter (TypeScript)

Thin TypeScript wrapper around the Python RAGAS evaluator: the TypeScript side
passes samples to `evaluate.py`, which returns per-metric and per-sample scores.

```
src/ragas/adapter.ts  ──stdin/JSON──▶  ragas/evaluate.py  ──▶  ragas (Python)
```

## Configuration

Everything comes from `.env` — no provider is baked in:

| Variable | Used for |
|---|---|
| `LLM_BASE_URL`, `LLM_API_KEY` | judge LLM endpoint (any OpenAI-compatible API) |
| `EVAL_MODEL` | judge model id (defaults to `LLM_MODEL`) |
| `EVAL_BASE_URL`, `EVAL_API_KEY` | optional separate judge endpoint |
| `EMBEDDINGS_BASE_URL`, `EMBEDDINGS_API_KEY` | embeddings endpoint (defaults to `LLM_*`) |
| `EMBEDDINGS_MODEL` | embeddings model id, required |

`answer_relevancy` needs embeddings; `context_precision` / `context_recall` need a
`reference` answer and are skipped (with a warning) when samples lack one.

## Install

```bash
python3 -m venv .venv
.venv/bin/pip install -r ragas/requirements.txt
```

The adapter uses `.venv/bin/python3` when present, otherwise `python3`.

## Usage

```ts
import { RagasAdapter } from './src/ragas/adapter';

const adapter = new RagasAdapter({ metrics: ['faithfulness', 'answer_relevancy'] });
const results = await adapter.evaluate([
  { question: '...', context: ['...'], answer: '...', reference: '...' },
]);
console.log(adapter.formatResults(results));
```

Direct CLI run (JSON on stdin):

```bash
echo '{"model":"…","metrics":["faithfulness"],"samples":[…]}` | .venv/bin/python3 ragas/evaluate.py
```

Full evaluation over the 40-sample dataset: `yarn eval`; E2E tests: `yarn test:integration`
(opt-in via `RAGAS_E2E=1`). The last committed run (40/40, overall 0.524) is in
[`../docs/eval/ragas-2026-12-10.json`](../docs/eval/ragas-2026-12-10.json).

If `yarn eval` dies with a Python traceback about `pydantic_core` (`ImportError: cannot
import name 'ArgsKwargs'`), an unrelated `PYTHONPATH` is shadowing the venv's packages —
run it as `env -u PYTHONPATH yarn eval`.
