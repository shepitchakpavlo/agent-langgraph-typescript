#!/usr/bin/env python3
"""Recon: 9router reasoning-effort conventions, tools, structured output, latency, cost."""
import json, os, sys, time, urllib.request, urllib.error

KEY = open(os.path.expanduser("~/.9router/api-key.txt")).read().strip()
BASE = "http://127.0.0.1:20128/v1"
OUT = os.path.join(os.path.dirname(__file__))
CALLS = 0
LIST_COST = 0.0
USAGE = {"prompt": 0, "completion": 0, "reasoning": 0}

MODELS = {
    "ocg/deepseek-v4.1-flash": ["none", "low", "medium", "high", "xhigh", "max"],
    "ocg/deepseek-flash": ["none", "high", "max"],
    "ocg/mimo-v2.6-flash": ["low", "medium", "high", "xhigh"],
    "ocg/glm-5.3-flash": ["minimal", "low", "medium", "high", "xhigh"],
    "ocg/qwen3.8-flash": ["none", "low", "medium", "high"],
    "ocg/hy3": ["none", "low", "medium", "high"],
    "ocg/minimax-m3": ["none", "thinking"],
    "ocg/mimo-v2.5": ["high", "max"],
}
# fixed convention order
CONVS = ["reasoning_effort", "reasoning.effort", "thinking.budget", "thinking_level", "none"]


def conv_body(name, level):
    if name == "reasoning_effort":
        return {"reasoning_effort": level}
    if name == "reasoning.effort":
        return {"reasoning": {"effort": level}}
    if name == "thinking.budget":
        return {"thinking": {"type": "enabled", "budget_tokens": 1024}}
    if name == "thinking_level":
        return {"thinking_level": level}
    return {}


def parse(raw):
    i = raw.find("data: [DONE]")
    if i > 0:
        raw = raw[:i].strip()
    elif "\ndata: " in raw:
        raw = raw[: raw.find("\ndata: ")].strip()
    try:
        return json.loads(raw)
    except Exception:
        return {"_raw": raw[:400]}


def call(body, timeout=150):
    global CALLS, LIST_COST
    CALLS += 1
    req = urllib.request.Request(
        BASE + "/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
    )
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status, payload = r.status, parse(r.read().decode())
    except urllib.error.HTTPError as e:
        status, payload = e.code, e.read().decode()[:500]
    except Exception as e:
        status, payload = -1, str(e)[:300]
    ms = round((time.time() - t) * 1000)
    rec = {"status": status, "ms": ms}
    if isinstance(payload, dict) and payload.get("choices"):
        ch = payload["choices"][0]
        msg = ch.get("message") or {}
        u = payload.get("usage") or {}
        det = (u.get("completion_tokens_details") or {})
        rec.update(
            content=msg.get("content"),
            reasoning_content=msg.get("reasoning_content") or msg.get("reasoning"),
            tool_calls=msg.get("tool_calls"),
            finish=ch.get("finish_reason"),
            usage={
                "prompt": u.get("prompt_tokens"),
                "completion": u.get("completion_tokens"),
                "reasoning": det.get("reasoning_tokens"),
                "cached": (u.get("prompt_tokens_details") or {}).get("cached_tokens"),
                "cost": u.get("cost"),
                "list_cost": (u.get("opencode") or {}).get("list_cost"),
            },
        )
        USAGE["prompt"] += u.get("prompt_tokens") or 0
        USAGE["completion"] += u.get("completion_tokens") or 0
        USAGE["reasoning"] += det.get("reasoning_tokens") or 0
        try:
            LIST_COST += float((u.get("opencode") or {}).get("list_cost") or 0)
        except Exception:
            pass
    else:
        rec["error"] = payload if isinstance(payload, str) else json.dumps(payload)[:500]
    return rec


def thinks(rec):
    if rec.get("status") != 200:
        return False
    rt = (rec.get("usage") or {}).get("reasoning") or 0
    if rt > 0:
        return True
    blob = (rec.get("content") or "") + (rec.get("reasoning_content") or "")
    return "<think" in blob or "thinking" in blob.lower()


def run(label, body, max_tokens=8):
    b = {
        "model": body.pop("model"),
        "messages": body.pop("messages", [{"role": "user", "content": "Reply with OK"}]),
        "max_tokens": max_tokens,
    }
    b.update(body)
    rec = call(b)
    print(f"  {label} {rec['status']} {rec['ms']}ms reas={((rec.get('usage') or {}).get('reasoning'))}", flush=True)
    return rec


matrix = {}
for model, levels in MODELS.items():
    print("==", model, flush=True)
    matrix[model] = {}
    for level in levels:
        attempts = []
        winner = None
        convs = list(CONVS)
        if level == "none":
            convs.append("reasoning.enabled=false")
        for cname in convs:
            if cname == "reasoning.enabled=false":
                extra = {"reasoning": {"enabled": False}}
            elif cname == "none":
                extra = {}
            else:
                extra = conv_body(cname, level)
            rec = run(f"{level}/{cname}", {"model": model, **extra})
            attempts.append({"conv": cname, "status": rec["status"], "ms": rec["ms"],
                             "reasoning": (rec.get("usage") or {}).get("reasoning"),
                             "error": (rec.get("error") or "")[:220] or None})
            if rec["status"] == 200:
                winner = cname
                break
            if rec["status"] == -1:  # transport error, don't burn more
                break
        matrix[model][level] = {"winner": winner, "attempts": attempts}
    with open(os.path.join(OUT, "_matrix_progress.json"), "w") as f:
        json.dump(matrix, f, indent=1)

# behavior pass: same winner convention, max_tokens 200, measure reasoning
behavior = {}
for model, levels in MODELS.items():
    behavior[model] = {}
    for level in levels:
        w = matrix[model][level]["winner"]
        extra = {} if w in (None, "none") else ({"reasoning": {"enabled": False}} if w == "reasoning.enabled=false" else conv_body(w, level))
        rec = run(f"beh {level}/{w}", {"model": model, **extra}, max_tokens=200)
        behavior[model][level] = {"conv": w, "status": rec["status"], "ms": rec["ms"],
                                  "reasoning": (rec.get("usage") or {}).get("reasoning"),
                                  "completion": (rec.get("usage") or {}).get("completion"),
                                  "finish": rec.get("finish"),
                                  "content": (rec.get("content") or "")[:80],
                                  "err": (rec.get("error") or "")[:200] or None}

# baseline (no thinking param) for reference
baseline = {}
for model in MODELS:
    rec = run("baseline", {"model": model}, max_tokens=200)
    baseline[model] = {"status": rec["status"], "ms": rec["ms"],
                       "reasoning": (rec.get("usage") or {}).get("reasoning"),
                       "content": (rec.get("content") or "")[:80]}

json.dump({"matrix": matrix, "behavior": behavior, "baseline": baseline,
           "calls": CALLS, "list_cost": LIST_COST, "usage": USAGE},
          open(os.path.join(OUT, "_phase1.json"), "w"), indent=1)
print("PHASE1 calls", CALLS, "list_cost", round(LIST_COST, 6), flush=True)
