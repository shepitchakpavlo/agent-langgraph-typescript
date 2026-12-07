# 9router / ocg.* recon — reasoning params, tools, structured output, prices

Date: 2026-12-07 · Gateway `http://127.0.0.1:20128/v1` · upstream billing `OpenCode Go` (`usage.opencode.billing_source = "go"`)
Artifacts: `availability.json`, `prices.json` (this dir) · raw phases `_phase{1,2,3}.json` · scripts `probe.py`, `probe2.py`, `assemble.py`

## TL;DR

| | |
|---|---|
| Working reasoning param | **`reasoning_effort: "<level>"`** — one field for every model |
| Accepted aliases | `reasoning:{effort}` · `thinking:{type:"enabled",budget_tokens:N}` · `thinking:{type:"enabled"}` · `reasoning:{enabled:false}` |
| Ignored (200, no effect) | `thinking_level`, unknown fields (e.g. `totally_fake_param`) |
| Usable models | 5 of 8 — `deepseek-v4.1-flash`, `mimo-v2.6-flash`, `glm-5.3-flash`, `qwen3.8-flash`, `minimax-m3` |
| Dead | `deepseek-flash` (400 "not included in OpenCode Go"), `hy3` (410 deprecated → hy4), `mimo-v2.5` (410 deprecated) |
| Tool calling | ✅ all 5, `tool_choice:"auto"`, returns `query_memory` tool_call |
| Structured (functionCalling) | ✅ all 5, forced **and** `auto` |
| Calls / cost | 174 calls, list cost **$0.0091** measured (+~$0.0015 uninstrumented) ≈ **$0.011** — under the $0.50 cap |

## 1. Reasoning-effort discovery

Probe per cell: one `POST /chat/completions`, `max_tokens:8`, prompt `Reply with OK`, conventions tried in order
`reasoning_effort` → `reasoning:{effort}` → `thinking:{type:"enabled",budget_tokens:1024}` → `thinking_level` → bare → (`for none`) `reasoning:{enabled:false}`.
First 200 wins (30 cells, 30 first-try successes among usable models — the order never had to advance).

Why status alone is not proof: 4 of 5 models return 200 for **any** string (`reasoning_effort:"banana"` → 200).
Only `glm-5.3-flash` validates, and its 400 leaks the upstream enum:

```
[400] invalid_reasoning_effort: reasoning_effort must be one of none, minimal, low, medium, high, xhigh or max.
```

So the real test is behavioural. `thinking_level:"banana"` at `max_tokens:8` returned 200 with 0 reasoning tokens on every
model, and `thinking_level:"medium"` behaves identically to baseline → **field is swallowed by the gateway, never forwarded.**
`reasoning:{effort}` produced the same 400 as `reasoning_effort` on glm → alias normalised to `reasoning_effort`.

### Thinking curve (17*23 at max_tokens 800, reasoning_tokens)

| model | lowest level | highest level | verdict |
|---|---|---|---|
| deepseek-v4.1-flash | `none` 0 | `max` 25 | scales; `none` truly off |
| mimo-v2.6-flash | `low` 12 | `xhigh` 33 | scales; cannot disable |
| glm-5.3-flash | `minimal` 2 | `xhigh` 27 (`max` 47) | scales; cannot disable |
| qwen3.8-flash | `none` 0/absent | `high` 84 | scales; `none` truly off |
| minimax-m3 | `none` 0 | `thinking` 36 (`reasoning_effort:"high"` 27) | 2-state only |

Caveat: with a trivial prompt (`Reply with OK`) most models answer without thinking even at high effort — `reasoning_tokens:0`
there is adaptive behaviour, not a dropped parameter. Use the math prompt for signal; `availability.json` keeps both
(`reasoning_tokens_trivial_prompt` vs `thinking_curve_math_prompt`).

## 2. Per-model capability matrix

`max_tokens` 8 / trivial prompt for the level rows; tools & structured measured at the cheapest working level.

| model | levels | cheap | tools | structured (forced/auto) | latency (median / tools) | $ in / out per 1M | notes |
|---|---|---|---|---|---|---|---|
| `ocg/mimo-v2.6-flash` | low · medium · high · xhigh | low | ✅ 1779 ms | ✅ / ✅ | 1572 / 1779 ms | **0.14 / 0.28** | cheapest usable, 1M ctx, thinking mandatory |
| `ocg/qwen3.8-flash` | none · low · medium · high | none | ✅ 1066 ms | ✅ / ✅ | 1000 / 1066 ms | 0.15 / 0.47 | fastest good balance, cache write 0.20 |
| `ocg/deepseek-v4.1-flash` | none … max (6) | none | ✅ 2067 ms | ✅ / ✅ | 1319 / 2067 ms | 0.15 / 0.60 | 1M ctx; `json_schema` broken (see §3) |
| `ocg/glm-5.3-flash` | minimal … xhigh (5) | minimal | ✅ 2615 ms | ✅ / ✅ | 2024 / 2615 ms | 0.15 / 0.50 | only model that 400s on bad values; slowest |
| `ocg/minimax-m3` | none · thinking | none | ✅ 718 ms | ✅ / ✅ | **670 / 718 ms** | 0.30 / 1.20 | fastest, 4× the output price |
| `ocg/deepseek-flash` | none · high · max | — | — | — | — | 0.14 / 0.28¹ | 400 all conventions: not in OpenCode Go |
| `ocg/hy3` | none · low · medium · high | — | — | — | — | 0.14 / 0.58¹ | 410 `ModelDeprecated`, replacement `hy4` |
| `ocg/mimo-v2.5` | high · max | — | — | — | — | 0.14 / 0.28¹ | 410 `ModelDeprecated` |

¹ catalogue price only; model cannot be called.

Tool call shape is standard: `tool_calls[0].function.name == "query_memory"`, arguments valid JSON (`{"query":"LangGraph"}`).
`qwen3.8-flash` and `minimax-m3` additionally include `index:0` in the tool_call object — harmless for LangChain, but a
strict Zod schema on the raw message would reject it.

## 3. Structured output

`withStructuredOutput(..., method:"functionCalling")` works on all 5: forced `tool_choice:{type:"function",...}` and
`tool_choice:"auto"` both returned
`{"mode":"direct","reasoning":"Trivial arithmetic. Known answer 4. No research needed."}` — schema-valid, `additionalProperties:false` respected.

`response_format:{type:"json_schema", strict:true}` (the path the project avoids) was re-tested for the record:
`glm-5.3-flash` and `mimo-v2.6-flash` honoured it, **`deepseek-v4.1-flash` returned prose** — `"Direct answer."`, 200, no JSON.
Keeping `method:"functionCalling"` is correct.

## 4. Prices

Trusted source: **models.dev → provider `opencode-go`** (https://opencode.ai/inference/go/openai/v1) = exactly what this gateway bills.
Proof, not assumption: one call reported `prompt_tokens:784, cached:768, completion:3` and `list_cost:0.0000065`.
Replaying those numbers at opencode-go rates gives `16·0.15/1e6 + 768·0.003/1e6 + 3·0.60/1e6 = $0.0000065` — exact match.
Cross-check: OpenRouter (`/api/v1/models`) — same numbers for mimo/glm/qwen/minimax, but `deepseek-v4.1-flash` is
**$0.0503 / $0.48** there vs $0.15 / $0.60 on OpenCode Go (route discount, not our path).

Cache read is 2 % of input for deepseek-v4.1-flash (0.003) and 10 % for glm (0.03) — worth prompt caching for repeated
system prompts. Reasoning tokens bill as output.

Peak pricing: DeepSeek's first-party list doubles 01:00–04:00 and 06:00–10:00 UTC Mon–Fri. **No peak multiplier is
applied on this gateway** — every `list_cost` replayed at flat rates to the cent. OpenCode Go is subscription-billed
(`billing_source:"go"`), so cash spend today is $0; `list_cost` is the accounting figure.

## 5. Recommendations

- Default cheap agent model: `ocg/mimo-v2.6-flash` @ `reasoning_effort:"low"` — $0.14/$0.28, tools + structured clean, 1M ctx.
- When latency matters: `ocg/minimax-m3` @ `"none"` (670 ms) — pay 4× output only if you need the speed.
- When reasoning quality matters: `ocg/qwen3.8-flash` @ `"high"` (84 reasoning tokens on the math probe, still $0.47 out).
- Drop `deepseek-flash`, `hy3`, `mimo-v2.5` from any candidate list — they 400/410 before reaching the model.
- Send exactly one field: `reasoning_effort`. Never `thinking_level` — it is silently discarded, which would look like
  "levels don't work" while every call still returns 200.

## 6. Spend

| phase | calls | list cost |
|---|---|---|
| matrix + behaviour + baseline (`probe.py`) | 106 | $0.004523 |
| deep probe + tools + structured (`probe2.py`) | 30 | $0.004549 |
| json_schema / alias checks (`_phase3.json`) | 5 | ~$0.0001 |
| exploratory one-offs | 33 | ~$0.0015 |
| **total** | **174** | **≈ $0.011** |

No writes to `src/`, nothing committed.
