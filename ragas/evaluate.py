#!/usr/bin/env python3
"""
RAGAS Evaluation Script
Accepts JSON input via stdin or file path and outputs evaluation results as JSON.
"""

import os
import sys
import json
import math
import argparse
from typing import Dict, Any, List, Optional

from ragas import EvaluationDataset, RunConfig, evaluate
from ragas.metrics._faithfulness import Faithfulness
from ragas.metrics._answer_relevance import AnswerRelevancy
from ragas.metrics._context_precision import ContextPrecision
from ragas.metrics._context_recall import ContextRecall
from ragas.llms import LangchainLLMWrapper
from ragas.embeddings import LangchainEmbeddingsWrapper
from langchain_openai import ChatOpenAI, OpenAIEmbeddings as LangChainOpenAIEmbeddings


def parse_args() -> argparse.Namespace:
    """Parse command-line arguments."""
    parser = argparse.ArgumentParser(description="RAGAS Evaluation Script")
    parser.add_argument(
        "--input-file", type=str, help="Path to JSON file containing evaluation data"
    )
    parser.add_argument(
        "--output-file",
        type=str,
        help="Path to save evaluation results (optional, prints to stdout if not provided)",
    )
    return parser.parse_args()


def read_input(input_file: Optional[str]) -> Dict[str, Any]:
    """Read input data from file or stdin."""
    if input_file:
        with open(input_file, "r") as f:
            return json.load(f)
    return json.loads(sys.stdin.read())


def get_config(input_data: Dict[str, Any]) -> Dict[str, Any]:
    """Extract configuration from input data with environment variable fallbacks."""
    api_key = input_data.get("api_key") or os.environ.get("LLM_API_KEY")
    base_url = input_data.get("baseURL") or os.environ.get("LLM_BASE_URL")

    if not api_key:
        raise ValueError(
            "API key must be provided via input or the LLM_API_KEY environment variable"
        )

    model = input_data.get("model") or os.environ.get("EVAL_MODEL") or os.environ.get("LLM_MODEL")
    if not model:
        raise ValueError(
            "Model must be provided via input or the EVAL_MODEL/LLM_MODEL environment variable"
        )

    return {
        "api_key": api_key,
        "base_url": base_url,
        "model": model,
        "metrics": input_data.get("metrics", ["faithfulness", "answer_relevancy"]),
        # Per-operation timeout in seconds. RAGAS defaults to 180s x 10 retries,
        # which lets one flaky call stall an eval run for half an hour.
        "timeout": int(input_data.get("timeout") or os.environ.get("RAGAS_TIMEOUT") or 60),
        "embeddings": {
            "api_key": input_data.get("embeddings_api_key")
            or os.environ.get("EMBEDDINGS_API_KEY")
            or api_key,
            "base_url": input_data.get("embeddings_base_url")
            or os.environ.get("EMBEDDINGS_BASE_URL")
            or base_url,
            "model": input_data.get("embeddings_model")
            or os.environ.get("EMBEDDINGS_MODEL"),
        },
    }


def create_llm(config: Dict[str, Any]) -> Any:
    """Create and configure the LLM."""
    kwargs = {
        "model": config["model"],
        "api_key": config["api_key"],
    }
    if config["base_url"]:
        kwargs["base_url"] = config["base_url"]
    langchain_llm = ChatOpenAI(**kwargs)
    return LangchainLLMWrapper(langchain_llm)


def create_embeddings(config: Dict[str, Any]) -> Any:
    """Create and configure the embeddings model."""
    embeddings_cfg = config.get("embeddings") or {}
    base_url = embeddings_cfg.get("base_url") or config["base_url"]
    embeddings_model = embeddings_cfg.get("model")
    if not embeddings_model:
        # Never guess a model: a wrong id surfaces much later as a confusing
        # provider error ("No credentials for provider: openai").
        raise ValueError(
            "Embedding model must be provided via input 'embeddings_model' or "
            "the EMBEDDINGS_MODEL environment variable."
        )
    langchain_embeddings = LangChainOpenAIEmbeddings(
        model=embeddings_model,
        openai_api_key=embeddings_cfg.get("api_key") or config["api_key"],
        openai_api_base=base_url,
        # Send raw strings: token-array input is rejected by some gateways
        # (self-hosted/OpenAI-compatible embedding servers answer "invalid input type").
        check_embedding_ctx_length=False,
    )
    return LangchainEmbeddingsWrapper(embeddings=langchain_embeddings)


def create_metrics(llm: Any, embeddings: Any, metric_names: List[str]) -> List[Any]:
    """Instantiate the requested RAGAS metrics."""
    faithfulness_metric = Faithfulness(llm=llm)
    answer_relevancy_metric = AnswerRelevancy(llm=llm, embeddings=embeddings)
    context_precision_metric = ContextPrecision(llm=llm)
    context_recall_metric = ContextRecall(llm=llm)

    # Set embeddings on context metrics
    if hasattr(context_precision_metric, "embeddings"):
        context_precision_metric.embeddings = embeddings
    if hasattr(context_recall_metric, "embeddings"):
        context_recall_metric.embeddings = embeddings

    metric_map = {
        "faithfulness": faithfulness_metric,
        "answer_relevancy": answer_relevancy_metric,
        "context_precision": context_precision_metric,
        "context_recall": context_recall_metric,
    }

    metrics = []
    for metric_name in metric_names:
        if metric_name not in metric_map:
            raise ValueError(f"Unknown metric: {metric_name}")
        metrics.append(metric_map[metric_name])

    return metrics


def prepare_dataset(input_data: Dict[str, Any]) -> tuple[EvaluationDataset, bool]:
    """Convert input samples to a RAGAS EvaluationDataset.

    Returns the dataset and whether any sample carries a reference answer.
    Reference metrics run if at least one does; samples without one score NaN,
    which process_results() reports as null.
    """
    samples = input_data.get("samples", [])
    if not samples and "sample" in input_data:
        samples = [input_data["sample"]]

    if not samples:
        raise ValueError("No samples found in input data")

    eval_data = []
    for sample in samples:
        eval_item = {
            "user_input": sample.get("question", sample.get("user_input", "")),
            "retrieved_contexts": sample.get(
                "context", sample.get("retrieved_contexts", [])
            ),
            "response": sample.get("answer", sample.get("response", "")),
        }

        if "reference" in sample or "ground_truth" in sample:
            eval_item["reference"] = sample.get(
                "reference", sample.get("ground_truth", "")
            )

        eval_data.append(eval_item)

    has_reference = any("reference" in item and item["reference"] for item in eval_data)
    return EvaluationDataset.from_list(eval_data), has_reference


def safe_float(val: Any) -> Optional[float]:
    """Convert value to float, returning None for NaN."""
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return None
    return float(val)


def process_results(results: Any, metric_names: List[str]) -> Dict[str, Any]:
    """Convert RAGAS results to JSON-serializable dictionary."""
    results_dict = {"metrics": {}, "per_sample": []}

    if not hasattr(results, "to_pandas"):
        # Fallback for legacy format
        for key, value in results.items():
            results_dict["metrics"][key] = float(value)
        return results_dict

    df = results.to_pandas()

    # Calculate aggregate statistics
    for metric_name in metric_names:
        if metric_name in df.columns:
            col = df[metric_name]
            results_dict["metrics"][metric_name] = {
                "mean": safe_float(col.mean()),
                "std": safe_float(col.std()),
                "min": safe_float(col.min()),
                "max": safe_float(col.max()),
            }

    # Extract per-sample scores
    for idx, row in df.iterrows():
        sample_results = {}
        for metric_name in metric_names:
            if metric_name in df.columns:
                sample_results[metric_name] = safe_float(row[metric_name])

        results_dict["per_sample"].append({"index": idx, "scores": sample_results})

    return results_dict


def write_output(results_dict: Dict[str, Any], output_file: Optional[str]) -> None:
    """Write results to file or stdout."""
    output_json = json.dumps(results_dict, indent=2)

    if output_file:
        with open(output_file, "w") as f:
            f.write(output_json)
        print(f"Results saved to {output_file}", file=sys.stderr)
    else:
        print(output_json)


def main():
    """Main entry point for the RAGAS evaluation script."""
    args = parse_args()

    input_data = read_input(args.input_file)

    if not isinstance(input_data, dict):
        raise ValueError("Input must be a JSON object")

    config = get_config(input_data)

    llm = create_llm(config)
    embeddings = create_embeddings(config)
    dataset, has_reference = prepare_dataset(input_data)

    # context_precision/context_recall need a reference answer; drop them with a
    # clear warning instead of letting RAGAS fail on a missing column.
    metric_names = config["metrics"]
    if not has_reference:
        skipped = [m for m in metric_names if m in ("context_precision", "context_recall")]
        if skipped:
            print(
                f"Skipping {', '.join(skipped)}: no sample has a 'reference' answer.",
                file=sys.stderr,
            )
            metric_names = [m for m in metric_names if m not in skipped]

    if not metric_names:
        raise ValueError(
            "No metrics left to evaluate: context_precision/context_recall need a "
            "'reference' answer, and no other metrics were requested."
        )

    metrics = create_metrics(llm, embeddings, metric_names)

    print(
        f"Running evaluation with {len(metrics)} metric(s) on {len(dataset)} sample(s)...",
        file=sys.stderr,
    )
    # Bounded work: per-operation timeout + two retries, one worker pool that
    # packs every sample x metric into the same queue.
    run_config = RunConfig(
        timeout=config["timeout"],
        max_retries=2,
        # 8 workers against a single local gateway queue thrashes: ops then blow
        # the per-op timeout and come back unscored. 4 keeps the tail flat.
        max_workers=int(os.environ.get("RAGAS_MAX_WORKERS") or 4),
    )
    results = evaluate(dataset=dataset, metrics=metrics, run_config=run_config)

    results_dict = process_results(results, metric_names)
    write_output(results_dict, args.output_file)


if __name__ == "__main__":
    main()
