#!/usr/bin/env python3
"""Score saved answers with RAGAS under an explicit judge (model + effort).

Lives here because ragas/evaluate.py cannot pass reasoning_effort and cannot
report judge token usage. Same metric construction as ragas/evaluate.py.

    python experiments/ragas-ceiling/score.py --in runs/C.json --out scored/C-judge-luna.json \
        --judge ocg/gpt-5.6-luna --effort high
"""
import argparse
import json
import math
import os
import sys

from dotenv import load_dotenv

from langchain_core.callbacks import BaseCallbackHandler
from langchain_openai import ChatOpenAI, OpenAIEmbeddings as LangChainOpenAIEmbeddings
from ragas import EvaluationDataset, RunConfig, evaluate
from ragas.embeddings import LangchainEmbeddingsWrapper
from ragas.llms import LangchainLLMWrapper
from ragas.metrics._answer_relevance import AnswerRelevancy
from ragas.metrics._context_precision import ContextPrecision
from ragas.metrics._context_recall import ContextRecall
from ragas.metrics._faithfulness import Faithfulness

METRICS = ["faithfulness", "answer_relevancy", "context_precision", "context_recall"]


class Usage(BaseCallbackHandler):
    def __init__(self):
        self.inp = self.out = self.reasoning = self.calls = 0

    def on_llm_end(self, response, **kwargs):
        self.calls += 1
        try:
            gen = response.generations[0][0]
            u = getattr(getattr(gen, "message", None), "usage_metadata", None) or {}
            self.inp += u.get("input_tokens", 0) or 0
            self.out += u.get("output_tokens", 0) or 0
            self.reasoning += (u.get("output_token_details") or {}).get("reasoning", 0) or 0
        except Exception:
            pass


def price_of(model):
    table = json.load(open("experiments/ragas-ceiling/prices.json"))["models"]
    p = table.get(model)
    if not p:
        raise SystemExit(f"no price for {model}")
    return p


def safe(v):
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else f


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--judge", required=True)
    ap.add_argument("--effort", default=None)
    ap.add_argument("--label", default=None)
    ap.add_argument("--timeout", type=int, default=180)
    ap.add_argument("--bypass-temp", action="store_true")
    args = ap.parse_args()

    load_dotenv()
    doc = json.load(open(args.inp))
    rows = [s for s in doc["samples"] if not s.get("error")]
    if not rows:
        raise SystemExit("no successful samples to score")

    api_key = os.environ["LLM_API_KEY"]
    base_url = os.environ["LLM_BASE_URL"]

    # Same construction as ragas/evaluate.py (no temperature, no responses API):
    # some gpt-5.6 ids reject `temperature` and answer with content blocks.
    kwargs = {"model": args.judge, "api_key": api_key, "base_url": base_url, "use_responses_api": False}
    if args.effort:
        kwargs["model_kwargs"] = {"reasoning_effort": args.effort}
    usage = Usage()
    llm = LangchainLLMWrapper(
        ChatOpenAI(callbacks=[usage], **kwargs), bypass_temperature=args.bypass_temp, bypass_n=args.bypass_temp
    )
    embeddings = LangchainEmbeddingsWrapper(
        LangChainOpenAIEmbeddings(
            model=os.environ["EMBEDDINGS_MODEL"],
            openai_api_key=os.environ.get("EMBEDDINGS_API_KEY") or api_key,
            openai_api_base=os.environ.get("EMBEDDINGS_BASE_URL") or base_url,
            check_embedding_ctx_length=False,
        )
    )

    dataset = EvaluationDataset.from_list(
        [
            {
                "user_input": r["question"],
                "retrieved_contexts": r["context"],
                "response": r["answer"],
                "reference": r["reference"],
            }
            for r in rows
        ]
    )

    results = evaluate(
        dataset=dataset,
        metrics=[
            Faithfulness(llm=llm),
            AnswerRelevancy(llm=llm, embeddings=embeddings),
            ContextPrecision(llm=llm),
            ContextRecall(llm=llm),
        ],
        run_config=RunConfig(
            timeout=args.timeout, max_retries=2, max_workers=int(os.environ.get("RAGAS_MAX_WORKERS") or 4)
        ),
    )
    df = results.to_pandas()

    per_sample = []
    for pos, (_, row) in enumerate(df.iterrows()):
        per_sample.append(
            {
                "index": rows[pos]["index"],
                "answerChars": rows[pos].get("answerChars"),
                "scores": {m: safe(row[m]) if m in df.columns else None for m in METRICS},
            }
        )

    metrics = {}
    for m in METRICS:
        vals = [s["scores"][m] for s in per_sample if s["scores"][m] is not None]
        metrics[m] = {
            "mean": round(sum(vals) / len(vals), 4) if vals else None,
            "n": len(vals),
            "unscored": len(per_sample) - len(vals),
            "min": round(min(vals), 4) if vals else None,
            "max": round(max(vals), 4) if vals else None,
        }

    p = price_of(args.judge)
    out = {
        "cell": doc["cell"],
        "label": args.label or f"{doc['cell']}|judge={args.judge}@{args.effort or 'default'}",
        "judge": {"model": args.judge, "effort": args.effort, "metrics": METRICS},
        "n": len(rows),
        "metrics": metrics,
        "per_sample": per_sample,
        "judgeUsage": {
            "in": usage.inp,
            "out": usage.out,
            "reasoning": usage.reasoning,
            "calls": usage.calls,
            "costUSD": round((usage.inp * p["in"] + usage.out * p["out"]) / 1e6, 4),
        },
        "source": args.inp,
    }
    with open(args.out, "w") as f:
        json.dump(out, f, indent=2)
    summary = " ".join(f"{m}={metrics[m]['mean']}" for m in METRICS)
    print(f"{out['label']}: {summary} judge=${out['judgeUsage']['costUSD']}", file=sys.stderr)


if __name__ == "__main__":
    main()
