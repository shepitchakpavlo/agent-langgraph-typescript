#!/usr/bin/env python3
"""Phase 2: deep thinking probe, tool calling, functionCalling structured output."""
import json, os, time, urllib.request, urllib.error

KEY = open(os.path.expanduser("~/.9router/api-key.txt")).read().strip()
BASE = "http://127.0.0.1:20128/v1"
P = os.path.dirname(os.path.abspath(__file__))
CALLS = 0
LIST_COST = 0.0

def parse(raw):
    i = raw.find("data: [DONE]")
    if i > 0: raw = raw[:i].strip()
    elif "\ndata: " in raw: raw = raw[: raw.find("\ndata: ")].strip()
    try: return json.loads(raw)
    except Exception: return {"_raw": raw[:400]}

def call(body, timeout=150):
    global CALLS, LIST_COST
    CALLS += 1
    req = urllib.request.Request(BASE + "/chat/completions", data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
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
        ch = payload["choices"][0]; msg = ch.get("message") or {}; u = payload.get("usage") or {}
        det = u.get("completion_tokens_details") or {}
        rec.update(content=msg.get("content"), reasoning_content=msg.get("reasoning_content") or msg.get("reasoning"),
                   tool_calls=msg.get("tool_calls"), finish=ch.get("finish_reason"),
                   usage={"prompt": u.get("prompt_tokens"), "completion": u.get("completion_tokens"),
                          "reasoning": det.get("reasoning_tokens"),
                          "list_cost": (u.get("opencode") or {}).get("list_cost")})
        try: LIST_COST += float((u.get("opencode") or {}).get("list_cost") or 0)
        except Exception: pass
    else:
        rec["error"] = payload if isinstance(payload, str) else json.dumps(payload)[:500]
    return rec

def run(label, body, max_tokens=8):
    b = {"model": body.pop("model"), "messages": body.pop("messages", [{"role": "user", "content": "Reply with OK"}]), "max_tokens": max_tokens}
    b.update(body)
    rec = call(b)
    print(f"  {label} {rec['status']} {rec['ms']}ms reas={((rec.get('usage') or {}).get('reasoning'))}", flush=True)
    return rec

MODELS = {
    "ocg/deepseek-v4.1-flash": ["none", "low", "medium", "high", "xhigh", "max"],
    "ocg/mimo-v2.6-flash": ["low", "medium", "high", "xhigh"],
    "ocg/glm-5.3-flash": ["minimal", "low", "medium", "high", "xhigh"],
    "ocg/qwen3.8-flash": ["none", "low", "medium", "high"],
    "ocg/minimax-m3": ["none", "thinking"],
}

MATH = "What is 17*23? Think step by step, then reply with just the number."

TESTED = ["ocg/deepseek-v4.1-flash", "ocg/mimo-v2.6-flash", "ocg/glm-5.3-flash",
          "ocg/qwen3.8-flash", "ocg/minimax-m3"]

# --- deep probe: does the level actually change thinking? ---
deep = {}
for m in TESTED:
    levels = MODELS[m]
    deep[m] = {}
    for lv in [levels[0], levels[-1]]:
        rec = run(f"deep {lv}", {"model": m, "reasoning_effort": lv,
                                       "messages": [{"role": "user", "content": MATH}]}, max_tokens=800)
        rc = rec.get("reasoning_content")
        deep[m][lv] = {"status": rec["status"], "ms": rec["ms"],
                       "reasoning": (rec.get("usage") or {}).get("reasoning"),
                       "completion": (rec.get("usage") or {}).get("completion"),
                       "content": (rec.get("content") or "")[:120],
                       "reasoning_content": (rc or "")[:120] if rc else None,
                       "err": (rec.get("error") or "")[:200] or None}
    # retry minimax with thinking:{type:enabled}
    if m == "ocg/minimax-m3":
        for body in [{"thinking": {"type": "enabled"}},
                     {"thinking": {"type": "enabled", "budget_tokens": 2048}},
                     {"reasoning_effort": "high"}]:
            rec = run(f"minimax {json.dumps(body)}",
                            {"model": m, **body, "messages": [{"role": "user", "content": MATH}]}, max_tokens=800)
            deep[m][json.dumps(body)] = {"status": rec["status"], "ms": rec["ms"],
                                         "reasoning": (rec.get("usage") or {}).get("reasoning"),
                                         "content": (rec.get("content") or "")[:100],
                                         "reasoning_content": (rec.get("reasoning_content") or "")[:100] if rec.get("reasoning_content") else None,
                                         "err": (rec.get("error") or "")[:200] or None}
    if m == "ocg/glm-5.3-flash":
        for body in [{"thinking": {"type": "enabled"}}, {"reasoning_effort": "max"}]:
            rec = run(f"glm {json.dumps(body)}",
                            {"model": m, **body, "messages": [{"role": "user", "content": MATH}]}, max_tokens=800)
            deep[m][json.dumps(body)] = {"status": rec["status"], "ms": rec["ms"],
                                         "reasoning": (rec.get("usage") or {}).get("reasoning"),
                                         "content": (rec.get("content") or "")[:100],
                                         "reasoning_content": (rec.get("reasoning_content") or "")[:100] if rec.get("reasoning_content") else None,
                                         "err": (rec.get("error") or "")[:200] or None}

# --- tool calling ---
TOOLS = [{"type": "function", "function": {
    "name": "query_memory", "description": "Search long-term vector memory for relevant notes",
    "parameters": {"type": "object", "properties": {"query": {"type": "string", "description": "search query"}},
                   "required": ["query"]}}}]
tools = {}
for m in MODELS:
    lv = MODELS[m][0]
    rec = run("tools", {"model": m, "reasoning_effort": lv, "tools": TOOLS, "tool_choice": "auto",
                              "messages": [{"role": "user", "content": "Search your memory for notes about LangGraph."}]},
                    max_tokens=300)
    tc = rec.get("tool_calls") or []
    tools[m] = {"level": lv, "status": rec["status"], "ms": rec["ms"], "tool_calls": tc,
                "ok": bool(tc) and (tc[0].get("function", {}).get("name") == "query_memory"),
                "err": (rec.get("error") or "")[:220] or None}

# --- structured output via function calling ---
SCHEMA = {"type": "object", "properties": {
    "mode": {"type": "string", "enum": ["direct", "full"]},
    "reasoning": {"type": "string"}}, "required": ["mode", "reasoning"], "additionalProperties": False}
STOOL = [{"type": "function", "function": {"name": "structured_output", "description": "Emit the structured result",
                                           "parameters": SCHEMA}}]
structured = {}
for m in MODELS:
    lv = MODELS[m][0]
    for choice in ["forced", "auto"]:
        body = {"model": m, "reasoning_effort": lv, "tools": STOOL,
                "tool_choice": ({"type": "function", "function": {"name": "structured_output"}} if choice == "forced" else "auto"),
                "messages": [{"role": "user", "content": "Classify: should a direct answer be given, or a full research report? Topic: 'What is 2+2?'. Reply via structured_output."}]}
        rec = run(f"struct {choice}", body, max_tokens=300)
        parsed, ok = None, False
        for tc in (rec.get("tool_calls") or []):
            try:
                parsed = json.loads(tc["function"]["arguments"])
                ok = isinstance(parsed, dict) and parsed.get("mode") in ("direct", "full") and isinstance(parsed.get("reasoning"), str)
            except Exception:
                pass
        structured[m + "/" + choice] = {"level": lv, "status": rec["status"], "ms": rec["ms"],
                                        "parsed": parsed, "ok": ok,
                                        "content": (rec.get("content") or "")[:100] or None,
                                        "err": (rec.get("error") or "")[:220] or None}

out = {"deep": deep, "tools": tools, "structured": structured,
       "calls": CALLS, "list_cost": LIST_COST, "usage": {}}
json.dump(out, open(P + "/_phase2.json", "w"), indent=1)
print("PHASE2 calls", CALLS, "list_cost", round(LIST_COST, 6))
