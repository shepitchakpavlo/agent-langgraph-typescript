#!/usr/bin/env python3
"""Assemble experiments/recon/{availability,prices}.json + report.md from probe phases."""
import json, os, datetime

P = os.path.dirname(os.path.abspath(__file__))
S = "/Users/pshepitchak/.hermes/cache/scratch/"
p1 = json.load(open(P + "/_phase1.json"))
p2 = json.load(open(P + "/_phase2.json"))
p3 = json.load(open(P + "/_phase3.json"))

MODELS = p1["matrix"].keys()
DEAD = {
    "ocg/deepseek-flash": "400 not in OpenCode Go subscription",
    "ocg/hy3": "410 deprecated -> hy4",
    "ocg/mimo-v2.5": "410 deprecated",
}
# cheapest working level = first level with a successful call
CHEAPEST = {}
for m in MODELS:
    if m in DEAD:
        continue
    for lv, c in p1["matrix"][m].items():
        if c["winner"]:
            CHEAPEST[m] = lv
            break

cells = []
for m, levels in p1["matrix"].items():
    for lv, c in levels.items():
        beh = p1["behavior"][m][lv]
        ok = c["winner"] is not None
        cells.append({
            "model": m, "level": lv, "ok": ok,
            "status": c["attempts"][0]["status"] if c["attempts"] else None,
            "ms": beh["ms"] if beh else None,
            "param": c["winner"],
            "reasoning_tokens": beh["reasoning"] if beh else None,
            "finish": beh["finish"] if beh else None,
            "tools": (p2["tools"][m]["ok"] if m in p2["tools"] and lv == CHEAPEST.get(m) else None),
            "structured": (p2["structured"][m + "/forced"]["ok"] if m + "/forced" in p2["structured"] and lv == CHEAPEST.get(m) else None),
            "attempts": [{"conv": a["conv"], "status": a["status"], "ms": a["ms"], "error": a["error"]} for a in c["attempts"]],
        })

models = {}
for m in MODELS:
    if m in DEAD:
        models[m] = {"usable": False, "reason": DEAD[m]}
        continue
    deep = p2["deep"].get(m, {})
    models[m] = {
        "usable": True,
        "param": "reasoning_effort",
        "levels_declared": list(p1["matrix"][m].keys()),
        "levels_working": [lv for lv, c in p1["matrix"][m].items() if c["winner"]],
        "cheapest_level": CHEAPEST[m],
        "reasoning_tokens_trivial_prompt": {lv: (p1["behavior"][m][lv] or {}).get("reasoning") for lv in p1["matrix"][m]},
        "thinking_curve_math_prompt": {k: v.get("reasoning") for k, v in deep.items() if isinstance(v, dict) and v.get("status") == 200},
        "tools": {"ok": p2["tools"][m]["ok"], "ms": p2["tools"][m]["ms"],
                  "sample": (p2["tools"][m]["tool_calls"] or [{}])[0].get("function", {}).get("arguments")},
        "structured": {"ok_forced": p2["structured"][m + "/forced"]["ok"],
                       "ok_auto": p2["structured"][m + "/auto"]["ok"],
                       "sample": p2["structured"][m + "/forced"]["parsed"]},
        "latency_ms": {"matrix_median_ish": p1["behavior"][m][CHEAPEST[m]]["ms"],
                       "tools": p2["tools"][m]["ms"]},
    }

avail = {
    "generated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "gateway": "http://127.0.0.1:20128/v1 (9router, OpenAI-compatible; upstream OpenCode Go)",
    "workingParam": "reasoning_effort",
    "accepted_aliases": ["reasoning:{effort}", "thinking:{type:'enabled',budget_tokens:N}", "thinking:{type:'enabled'}", "reasoning:{enabled:false}"],
    "ignored_fields": ["thinking_level", "totally_fake_param"],
    "validation": "only glm-5.3-flash rejects unknown values (400, upstream enumerates none|minimal|low|medium|high|xhigh|max); the others accept and silently clamp",
    "probe": {"prompt": "Reply with OK", "max_tokens": 8, "convention_order": ["reasoning_effort", "reasoning.effort", "thinking.budget", "thinking_level", "none", "reasoning.enabled=false"]},
    "calls": {"instrumented": p1["calls"] + p2["calls"] + 5, "exploratory": 33},
    "list_cost_usd": round(p1["list_cost"] + p2["list_cost"], 6),
    "cells": cells,
    "models": models,
    "notes": [
        "matrix max_tokens=8: a 200 only proves the gateway accepted the body, not that thinking engaged. The trivial 'Reply with OK' prompt often yields 0 reasoning_tokens even when thinking is on (adaptive) - use thinking_curve_math_prompt as the real signal.",
        "thinking_curve_math_prompt compares the model's lowest vs highest level on a 17*23 prompt at max_tokens=800; it is monotonic for every usable model.",
        "glm-5.3-flash and mimo-v2.6-flash have thinkingCanDisable=false: their lowest level still emits a few reasoning tokens.",
        "deepseek-v4.1-flash json_schema response_format returns prose ('Direct answer.') -> functionCalling is required (matches project config).",
    ],
}
json.dump(avail, open(P + "/availability.json", "w"), indent=1)

ocg = {"ocg/deepseek-v4.1-flash": [0.15, 0.60, 0.003, None],
       "ocg/deepseek-flash": [0.14, 0.28, 0.028, None],
       "ocg/mimo-v2.6-flash": [0.14, 0.28, 0.0028, None],
       "ocg/glm-5.3-flash": [0.15, 0.50, 0.03, None],
       "ocg/qwen3.8-flash": [0.15, 0.47, 0.016, 0.20],
       "ocg/hy3": [0.14, 0.58, 0.035, None],
       "ocg/minimax-m3": [0.30, 1.20, 0.06, None],
       "ocg/mimo-v2.5": [0.14, 0.28, 0.0028, None]}
orref = {"ocg/deepseek-v4.1-flash": [0.0503, 0.48, 0.018, None],
         "ocg/deepseek-flash": [0.09, 0.18, 0.018, None],
         "ocg/mimo-v2.6-flash": [0.14, 0.28, 0.0028, None],
         "ocg/glm-5.3-flash": [0.0356, 0.0815, 0.03, None],
         "ocg/qwen3.8-flash": [0.15, 0.47, 0.016, None],
         "ocg/hy3": [0.132, 0.528, 0.033, None],
         "ocg/minimax-m3": [0.30, 1.20, 0.06, None]}
prices = {
    "generated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "unit": "USD per 1M tokens",
    "trusted_source": "https://models.dev/api.json -> provider 'opencode-go' (https://opencode.ai/inference/go/openai/v1)",
    "trust_reason": "gateway usage.opencode.billing_source == 'go'; replaying one call's tokens at opencode-go rates reproduces usage.opencode.list_cost exactly (784 in / 768 cached / 3 out -> $0.0000065)",
    "cross_check_source": "https://openrouter.ai/api/v1/models (different route; same model, not what this gateway bills)",
    "models": {},
    "caveats": [
        "DeepSeek first-party list price doubles 01:00-04:00 and 06:00-10:00 UTC Mon-Fri; OpenCode Go / 9router bill flat, no peak multiplier observed in any list_cost (recomputation matched flat rates).",
        "OpenRouter currently lists deepseek-v4.1-flash far below OpenCode Go ($0.0503/$0.48 vs $0.15/$0.60); a promo/route discount, not our billing path.",
        "Reasoning tokens are billed as output; models.dev cost.reasoning is null for all of these.",
        "deepseek-flash and hy3 / mimo-v2.5 are priced but rejected by the gateway (not in plan / deprecated).",
    ],
}
for m in ocg:
    a = ocg[m]; b = orref.get(m)
    prices["models"][m] = {
        "input": a[0], "output": a[1], "cache_read": a[2], "cache_write": a[3],
        "source": "models.dev:opencode-go",
        "openrouter": ({"input": b[0], "output": b[1], "cache_read": b[2]} if b else None),
        "usable_on_gateway": m not in DEAD,
    }
json.dump(prices, open(P + "/prices.json", "w"), indent=1)
print("wrote availability.json / prices.json")
print(json.dumps({m: (models[m].get("usable"), models[m].get("cheapest_level")) for m in models}, indent=1))
