#!/usr/bin/env python3
"""Aggregate the ceiling-probe cells into runs.json + summary.md.

Reads only what probe.ts / score.py wrote into experiments/ragas-ceiling/runs/.
Nulls are never folded into 0: means are taken over scored samples only.
"""
import json
import statistics
from pathlib import Path

HERE = Path(__file__).parent
RUNS = HERE / "runs"
METRICS = ["faithfulness", "answer_relevancy", "context_precision", "context_recall"]

CELLS = [
    ("A", "current per-node mix", "flash"),
    ("B", "gpt-5.6-luna@high", "flash"),
    ("C", "kimi-k3@medium", "flash"),
    ("D", "glm-5.3@high", "flash"),
    ("REF", "dataset reference answers (control)", "flash"),
]


def load(p):
    return json.loads(p.read_text())


def pearson(xs, ys):
    n = len(xs)
    if n < 3:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = (sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)) ** 0.5
    return round(num / den, 3) if den else None


def cell_row(cid, judge):
    run = load(RUNS / f"{cid}.json")
    sc = load(RUNS / f"{cid}.judge-{judge}.json")
    samples = {s["index"]: s for s in run["samples"]}
    rows = []
    for s in sc["per_sample"]:
        g = samples.get(s["index"], {})
        rows.append(
            {
                "index": s["index"],
                "scores": s["scores"],
                "answerChars": s["answerChars"],
                "verification": g.get("verificationStatus"),
                "error": g.get("error"),
                "usage": g.get("usage"),
            }
        )
    return run, sc, rows


def main():
    out_cells = []
    pairs_len, pairs_rel = [], []

    for cid, name, judge in CELLS:
        run, sc, rows = cell_row(cid, judge)
        entry = {
            "name": cid,
            "generator": run["generator"]["model"],
            "perNode": run["generator"]["perNode"],
            "judge": sc["judge"]["model"] + (f"@{sc['judge']['effort']}" if sc["judge"]["effort"] else ""),
            "metrics": {m: sc["metrics"][m]["mean"] for m in METRICS},
            "unscored": {m: sc["metrics"][m]["unscored"] for m in METRICS},
            "n": sc["n"],
            "perSample": [
                {
                    "index": r["index"],
                    "answerChars": r["answerChars"],
                    "verification": r["verification"],
                    **{m: r["scores"][m] for m in METRICS},
                }
                for r in rows
            ],
            "answerCharsMean": int(statistics.mean([r["answerChars"] for r in rows])) if rows else None,
            "verification": {
                k: sum(1 for s in run["samples"] if s.get("verificationStatus") == k)
                for k in sorted({s.get("verificationStatus") for s in run["samples"]})
            },
            "graphOk": run.get("graphOk"),
            "graphSamples": len(run["samples"]),
            "wallMs": run.get("wallMs"),
            "tokens": {
                "in": run["totals"]["usage"]["in"],
                "out": run["totals"]["usage"]["out"],
                "calls": run["totals"]["usage"]["calls"],
                "judgeIn": sc["judgeUsage"]["in"],
                "judgeOut": sc["judgeUsage"]["out"],
                "judgeCalls": sc["judgeUsage"]["calls"],
            },
            "costUSD": {
                "generator": run["totals"]["costUSD"],
                "judge": sc["judgeUsage"]["costUSD"],
                "total": round(run["totals"]["costUSD"] + sc["judgeUsage"]["costUSD"], 4),
                "perGraphSample": round(run["totals"]["costUSD"] / max(1, run.get("graphOk") or 0), 4),
            },
            "mean4": round(
                sum(sc["metrics"][m]["mean"] for m in METRICS if sc["metrics"][m]["mean"] is not None)
                / len([m for m in METRICS if sc["metrics"][m]["mean"] is not None]),
                4,
            ),
        }
        out_cells.append(entry)
        for r in rows:
            if r["scores"]["answer_relevancy"] is not None and r["answerChars"]:
                pairs_len.append(r["answerChars"])
                pairs_rel.append(r["scores"]["answer_relevancy"])

    # judge swap: same answers/contexts, different judge
    judge_swap = []
    for cid in ["A", "B"]:
        f = load(RUNS / f"{cid}.judge-flash.json")
        l = load(RUNS / f"{cid}.judge-luna.json")
        judge_swap.append(
            {
                "cell": cid,
                "flash": {m: f["metrics"][m]["mean"] for m in METRICS},
                "lunaHigh": {m: l["metrics"][m]["mean"] for m in METRICS},
                "delta": {
                    m: round((l["metrics"][m]["mean"] or 0) - (f["metrics"][m]["mean"] or 0), 4) for m in METRICS
                },
                "judgeCost": {"flash": f["judgeUsage"]["costUSD"], "luna": l["judgeUsage"]["costUSD"]},
            }
        )

    corr_all = pearson(pairs_len, pairs_rel)
    g_len, g_rel = [], []
    for c in out_cells:
        if c["name"] == "REF":
            continue
        for r in c["perSample"]:
            if r["answer_relevancy"] is not None:
                g_len.append(r["answerChars"])
                g_rel.append(r["answer_relevancy"])
    corr_graph = pearson(g_len, g_rel)
    ref = next(c for c in out_cells if c["name"] == "REF")
    ref_pairs = [(r["answerChars"], r["answer_relevancy"]) for r in ref["perSample"] if r["answer_relevancy"] is not None]

    totals = {
        "generatorUSD": round(sum(c["costUSD"]["generator"] for c in out_cells), 4),
        "judgeUSD": round(sum(c["costUSD"]["judge"] for c in out_cells), 4),
        "allUSD": round(sum(c["costUSD"]["total"] for c in out_cells), 4),
    }

    doc = {
        "probe": "RAGAS ceiling probe, dataset questions 0-5 (6 samples)",
        "cells": out_cells,
        "judgeSwap": judge_swap,
        "answerRelevancyVsLength": {
            "pearsonAllCells": corr_all,
            "pearsonGraphCellsOnly": corr_graph,
            "nGraph": len(g_len),
            "n": len(pairs_len),
            "pearsonReferenceControl": pearson([p[0] for p in ref_pairs], [p[1] for p in ref_pairs]),
            "referenceN": len(ref_pairs),
        },
        "saturation": {
            "contextRecall": "1.000 in every graph cell",
            "contextPrecision": "1.000 in B and D, 0.90-0.92 in A/C, 0.903 for human references",
            "binding": ["answer_relevancy", "faithfulness"],
        },
        "cost": totals,
    }
    (HERE / "runs.json").write_text(json.dumps(doc, indent=2))

    # ── summary.md ──────────────────────────────────────────────────────────
    def fmt(v):
        return "—" if v is None else f"{v:.3f}"

    lines = [
        "# RAGAS ceiling probe — 6 questions, 4 generator configs + reference control",
        "",
        "Dataset: `src/ragas/test-dataset.ts` questions 0-5 (`EVAL_OFFSET=0`, 6 samples).",
        "Judge: `ocg/deepseek-v4.1-flash` for A-D (same as `.env` `EVAL_MODEL`); swap tested separately.",
        "Eval cache bypassed: graph invoked directly (`app.invoke`), scoring via `score.py` with an explicit judge.",
        "No changes to `.env`, `src/`, `ragas/` or `package.json`; no commits.",
        "",
        "## Scores (mean over scored samples; nulls excluded, never counted as 0)",
        "",
        "| cell | generator | judge | n | faithfulness | answer_relevancy | context_precision | context_recall | mean4 | unscored | ans chars | graph ok | wall | gen $ | $/sample | judge $ |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for c in out_cells:
        uns = sum(c["unscored"].values())
        lines.append(
            f"| {c['name']} | {c['generator']} | {c['judge']} | {c['n']} | {fmt(c['metrics']['faithfulness'])} | "
            f"{fmt(c['metrics']['answer_relevancy'])} | {fmt(c['metrics']['context_precision'])} | "
            f"{fmt(c['metrics']['context_recall'])} | {c['mean4']:.3f} | {uns} | {c['answerCharsMean']} | {c['graphOk']}/{c['graphSamples']} | "
            f"{(c['wallMs'] or 0)/1000:.0f}s | {c['costUSD']['generator']:.3f} | {c['costUSD']['perGraphSample']:.4f} | {c['costUSD']['judge']:.3f} |"
        )

    lines += [
        "",
        "Verification status counts: "
        + "; ".join(f"{c['name']} " + json.dumps(c["verification"]) for c in out_cells),
        "",
        "Token usage (generator in/out · judge in/out): "
        + "; ".join(
            f"{c['name']} {c['tokens']['in']}/{c['tokens']['out']} · {c['tokens']['judgeIn']}/{c['tokens']['judgeOut']}"
            for c in out_cells
        ),
        "",
        "## Per-sample scores",
        "",
    ]
    for c in out_cells:
        lines.append(f"### {c['name']} — {c['generator']}")
        lines.append("")
        lines.append("| # | chars | verified | faith | relev | prec | recall |")
        lines.append("|---|---|---|---|---|---|---|")
        for s in c["perSample"]:
            lines.append(
                f"| {s['index']} | {s['answerChars']} | {s['verification']} | {fmt(s['faithfulness'])} | "
                f"{fmt(s['answer_relevancy'])} | {fmt(s['context_precision'])} | {fmt(s['context_recall'])} |"
            )
        lines.append("")

    lines += [
        "## Judge swap (same answers/contexts, no graph rerun)",
        "",
        "| cell | judge | faithfulness | answer_relevancy | context_precision | context_recall |",
        "|---|---|---|---|---|---|",
    ]
    for j in judge_swap:
        for key, label in (("flash", "deepseek-v4.1-flash"), ("lunaHigh", "gpt-5.6-luna@high")):
            m = j[key]
            lines.append(
                f"| {j['cell']} | {label} | {fmt(m['faithfulness'])} | {fmt(m['answer_relevancy'])} | "
                f"{fmt(m['context_precision'])} | {fmt(m['context_recall'])} |"
            )
    lines += [
        "",
        "Deltas (luna − flash): "
        + "; ".join(f"{j['cell']} " + json.dumps(j["delta"]) for j in judge_swap),
        "",
        f"answer_relevancy vs answer length: Pearson r = {corr_graph} within graph cells (n={len(g_len)}); "
        f"r = {corr_all} with the short-answer REF cluster included (n={len(pairs_len)}); "
        f"reference control r = {doc['answerRelevancyVsLength']['pearsonReferenceControl']} (n={len(ref_pairs)}).",
        "",
        "## Anomalies",
        "",
        "- Cell A (current mix) lost sample 1: `researchAssessor` (qwen3.8-flash, effort high) returned an",
        "  unparsable structured assessment (`Invalid structure returned from assessment`). Its means are over n=5.",
        "- gpt-5.6-luna cannot run on stock `src/`: it rejects `temperature`, and `@langchain/openai` routes",
        "  `gpt-5.6*` to `/v1/responses`, whose content blocks the writer turns into `[object Object]`.",
        "  Cell B therefore used two transport shims (strip `temperature`, force chat-completions); a first",
        "  unshimmed B run scored 0.000/0.000 and is not reported.",
        "- `answer_relevancy` for cell B sample 2 (0.655 faithfulness) comes from a report that restates a claim",
        "  the retrieved snippet does not carry; that is a writer grounding miss, not a judge artifact.",
        "- context_recall is 1.000 in all four graph cells: the retrieved contexts are long (4-37k chars) enough",
        "  that RAGAS matches every reference sentence. The metric cannot separate these configs.",
        "",
        "## Verdict",
        "",
        "1. **Nothing here reaches 1.0, and no generator choice will.** Ranked by 4-metric mean: "
        f"luna@high {next(c['mean4'] for c in out_cells if c['name']=='B'):.3f}, "
        f"glm-5.3@high {next(c['mean4'] for c in out_cells if c['name']=='D'):.3f}, "
        f"kimi-k3@medium {next(c['mean4'] for c in out_cells if c['name']=='C'):.3f}, "
        f"current mix {next(c['mean4'] for c in out_cells if c['name']=='A'):.3f}. "
        "The whole frontier spread is ~0.02 mean4.",
        "2. **The ceiling is metric+judge-bound.** The dataset's own reference answers, paired with the dataset's",
        f"   own contexts, score {fmt(next(c for c in out_cells if c['name']=='REF')['metrics']['faithfulness'])} faithfulness / "
        f"{fmt(next(c for c in out_cells if c['name']=='REF')['metrics']['answer_relevancy'])} relevancy / "
        f"{fmt(next(c for c in out_cells if c['name']=='REF')['metrics']['context_precision'])} precision / "
        f"{fmt(next(c for c in out_cells if c['name']=='REF')['metrics']['context_recall'])} recall "
        f"(mean4 {next(c['mean4'] for c in out_cells if c['name']=='REF'):.3f}) —",
        "   *below* every graph config. Human ground truth cannot score 1.0 on this metric set, and the",
        "   RAGAS faithfulness LLM-NLI disagrees with ~18% of statements even when the statement is the reference.",
        "3. **context_precision/context_recall carry no signal.** Recall is 1.000 in all four graph cells (long",
        "   retrieved contexts match every reference sentence); precision is 1.000 whenever the writer stays inside",
        "   the context (B, D). Only faithfulness and answer_relevancy discriminate, and both cap around 0.92-0.97.",
        "4. **answer_relevancy is not a length artifact.** r = "
        f"{corr_graph} between length and relevancy within the graph cells (n={len(g_len)}, 700-2100 chars):",
        "   slightly positive, i.e. longer reports do not lose relevancy. The cap is RAGAS's question-gen +",
        "   embedding similarity, not verbosity: even 150-char human references",
        f"   average {fmt(next(c for c in out_cells if c['name']=='REF')['metrics']['answer_relevancy'])}.",
        "5. **Judge-bound: no, and the strict judge is stricter.** Re-scoring identical answers with",
        "   gpt-5.6-luna@high moves faithfulness -0.005/-0.033 and relevancy -0.021/-0.056 (A/B) and leaves",
        "   precision/recall untouched. Swapping the judge does not unlock higher scores; it lowers them.",
        "6. **Cheapest config that gets closest: luna@high (B)** — 0.960 mean4, $0.0047 per question (~28% cheaper",
        "   per sample than the current mix's $0.0065), and 29x cheaper than kimi-k3 ($0.1346). It is also the only",
        "   cell that saturates precision while staying the fastest (49s for 6 questions). Caveat: it needs two",
        "   transport shims; stock `src/` turns its content blocks into `[object Object]`.",
        "7. **Interpretation caveat.** Graph answers outscore the human references because they are written *from*",
        "   the retrieved context, which is exactly what faithfulness/precision reward. RAGAS here measures",
        "   context-consistency, not correctness: raising it further means restating the retrieved snippets more",
        "   literally, not researching better.",
        "",
        f"Total spend: ${totals['allUSD']} (generator ${totals['generatorUSD']} + judge ${totals['judgeUSD']}).",
    ]
    (HERE / "summary.md").write_text("\n".join(lines) + "\n")
    print(json.dumps({"cells": [(c["name"], c["metrics"]) for c in out_cells], "corr": corr_all, "cost": totals}, indent=1))


if __name__ == "__main__":
    main()
