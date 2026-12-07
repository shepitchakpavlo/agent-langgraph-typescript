# Matrix v1 — cheap models × effort × node

Generated 2026-12-07T12:16:31.943Z from `experiments/runs/*.jsonl` (isolated copy, frozen fixtures: writer 8, analyst 6, assessor 8 cases).
Cells: 39 (13 model-effort combos × 3 nodes). Total spend: $0.1570.

## writer

| model | effort | n | validity | bounds | quality | in | out | reasoning | cost $ | p50 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 8 | 100% | 88% | 1.00 | 24812 | 840 | 277 | 0.00423 | 2464 | 237 |
| ocg/deepseek-v4.1-flash | low | 8 | 100% | 100% | 1.00 | 24812 | 816 | 194 | 0.00421 | 3361 | 237 |
| ocg/deepseek-v4.1-flash | high | 8 | 100% | 88% | 1.00 | 24812 | 772 | 223 | 0.00418 | 2544 | 239 |
| ocg/deepseek-v4.1-flash | max | 8 | 100% | 100% | 1.00 | 24812 | 999 | 426 | 0.00432 | 2085 | 231 |
| ocg/glm-5.3-flash | minimal | 8 | 88% | 88% | 0.91 | 24544 | 450 | 0 | 0.00391 | 964 | 232 |
| ocg/glm-5.3-flash | medium | 8 | 88% | 75% | 0.91 | 24544 | 570 | 65 | 0.00397 | 2031 | 228 |
| ocg/glm-5.3-flash | xhigh | 8 | 100% | 88% | 0.97 | 24544 | 1288 | 795 | 0.00433 | 1226 | 224 |
| ocg/mimo-v2.6-flash | low | 8 | 100% | 100% | 1.00 | 24568 | 912 | 255 | 0.00369 | 3926 | 271 |
| ocg/mimo-v2.6-flash | high | 8 | 100% | 100% | 0.92 | 24568 | 1007 | 273 | 0.00372 | 4828 | 246 |
| ocg/mimo-v2.6-flash | xhigh | 8 | 100% | 100% | 1.00 | 24568 | 1125 | 233 | 0.00375 | 4823 | 266 |
| ocg/qwen3.8-flash | none | 8 | 100% | 62% | 0.97 | 25060 | 3002 | 2488 | 0.00517 | 2570 | 187 |
| ocg/qwen3.8-flash | low | 8 | 100% | 88% | 0.97 | 24964 | 1110 | 429 | 0.00427 | 1965 | 227 |
| ocg/qwen3.8-flash | high | 8 | 100% | 88% | 0.97 | 25060 | 3954 | 3509 | 0.00562 | 3050 | 172 |

## analyst

| model | effort | n | validity | bounds | quality | in | out | reasoning | cost $ | p50 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 6 | 83% | 100% | 1.00 | 19447 | 2229 | 457 | 0.00425 | 5995 | 235 |
| ocg/deepseek-v4.1-flash | low | 6 | 83% | 100% | 1.00 | 19447 | 1518 | 86 | 0.00383 | 3143 | 261 |
| ocg/deepseek-v4.1-flash | high | 6 | 83% | 100% | 1.00 | 19447 | 1948 | 313 | 0.00409 | 3096 | 245 |
| ocg/deepseek-v4.1-flash | max | 6 | 83% | 100% | 1.00 | 19447 | 2192 | 535 | 0.00423 | 3197 | 236 |
| ocg/glm-5.3-flash | minimal | 6 | 100% | 100% | 1.00 | 18584 | 859 | 0 | 0.00322 | 3496 | 311 |
| ocg/glm-5.3-flash | medium | 6 | 100% | 100% | 1.00 | 18584 | 951 | 65 | 0.00326 | 1877 | 306 |
| ocg/glm-5.3-flash | xhigh | 6 | 83% | 100% | 1.00 | 18584 | 1327 | 348 | 0.00345 | 4237 | 290 |
| ocg/mimo-v2.6-flash | low | 6 | 83% | 100% | 0.83 | 18212 | 1524 | 444 | 0.00298 | 9107 | 280 |
| ocg/mimo-v2.6-flash | high | 6 | 67% | 100% | 0.83 | 18217 | 1686 | 680 | 0.00302 | 11555 | 276 |
| ocg/mimo-v2.6-flash | xhigh | 6 | 83% | 100% | 1.00 | 18217 | 1289 | 237 | 0.00291 | 7719 | 343 |
| ocg/qwen3.8-flash | none | 6 | 83% | 100% | 1.00 | 19582 | 2259 | 1008 | 0.00400 | 4469 | 250 |
| ocg/qwen3.8-flash | low | 6 | 100% | 100% | 1.00 | 19510 | 1393 | 227 | 0.00358 | 3352 | 279 |
| ocg/qwen3.8-flash | high | 6 | 83% | 100% | 1.00 | 19582 | 1955 | 712 | 0.00386 | 4469 | 259 |

## assessor

| model | effort | n | validity | bounds | quality | in | out | reasoning | cost $ | p50 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 8 | 100% | 100% | 0.62 | 26277 | 1005 | 459 | 0.00454 | 2876 | 138 |
| ocg/deepseek-v4.1-flash | low | 8 | 100% | 100% | 0.62 | 26277 | 966 | 418 | 0.00452 | 3067 | 138 |
| ocg/deepseek-v4.1-flash | high | 8 | 100% | 100% | 0.62 | 26277 | 1032 | 497 | 0.00456 | 2568 | 137 |
| ocg/deepseek-v4.1-flash | max | 8 | 100% | 100% | 0.75 | 26277 | 1673 | 1109 | 0.00495 | 1715 | 152 |
| ocg/glm-5.3-flash | minimal | 8 | 100% | 100% | 0.62 | 25131 | 229 | 11 | 0.00388 | 680 | 161 |
| ocg/glm-5.3-flash | medium | 8 | 100% | 100% | 0.75 | 25131 | 337 | 90 | 0.00394 | 1076 | 190 |
| ocg/glm-5.3-flash | xhigh | 8 | 100% | 100% | 0.75 | 25131 | 1061 | 830 | 0.00430 | 2397 | 174 |
| ocg/mimo-v2.6-flash | low | 8 | 88% | 100% | 0.50 | 24611 | 704 | 402 | 0.00364 | 3402 | 137 |
| ocg/mimo-v2.6-flash | high | 8 | 100% | 100% | 0.62 | 24621 | 803 | 477 | 0.00367 | 4612 | 170 |
| ocg/mimo-v2.6-flash | xhigh | 8 | 100% | 100% | 0.75 | 24616 | 872 | 558 | 0.00369 | 3829 | 203 |
| ocg/qwen3.8-flash | none | 8 | 100% | 100% | 0.75 | 26459 | 1182 | 760 | 0.00452 | 2203 | 166 |
| ocg/qwen3.8-flash | low | 8 | 75% | 100% | 0.50 | 26363 | 696 | 323 | 0.00428 | 2014 | 117 |
| ocg/qwen3.8-flash | high | 8 | 100% | 100% | 0.75 | 26459 | 1041 | 600 | 0.00446 | 2204 | 168 |

## Effort slope (lowest → highest level)

| node | model | levels | dQuality | dOut/case | reasoning/case by level | spread | knob |
|---|---|---|---|---|---|---|---|
| writer | ocg/mimo-v2.6-flash | low/high/xhigh | +0.00 | +27 | 32/34/29 | 14.7% (29..34) | noisy |
| writer | ocg/qwen3.8-flash | none/low/high | +0.00 | +119 | 311/54/439 | 87.8% (54..439) | noisy |
| writer | ocg/glm-5.3-flash | minimal/medium/xhigh | +0.06 | +105 | 0/8/99 | 100.0% (0..99) | scaling |
| writer | ocg/deepseek-v4.1-flash | none/low/high/max | +0.00 | +20 | 35/24/28/53 | 54.5% (24..53) | noisy |
| analyst | ocg/mimo-v2.6-flash | low/high/xhigh | +0.17 | -39 | 74/113/40 | 65.1% (40..113) | noisy |
| analyst | ocg/qwen3.8-flash | none/low/high | +0.00 | -51 | 168/38/119 | 77.5% (38..168) | noisy |
| analyst | ocg/glm-5.3-flash | minimal/medium/xhigh | +0.00 | +78 | 0/11/58 | 100.0% (0..58) | scaling |
| analyst | ocg/deepseek-v4.1-flash | none/low/high/max | +0.00 | -6 | 76/14/52/89 | 83.9% (14..89) | noisy |
| assessor | ocg/mimo-v2.6-flash | low/high/xhigh | +0.25 | +21 | 50/60/70 | 28.0% (50..70) | scaling |
| assessor | ocg/qwen3.8-flash | none/low/high | +0.00 | -18 | 95/40/75 | 57.5% (40..95) | noisy |
| assessor | ocg/glm-5.3-flash | minimal/medium/xhigh | +0.12 | +104 | 1/11/104 | 98.7% (1..104) | scaling |
| assessor | ocg/deepseek-v4.1-flash | none/low/high/max | +0.12 | +84 | 57/52/62/139 | 62.3% (52..139) | noisy |

## Marginal cost of +0.01 quality (lowest → highest level)

| node | model | dQuality | dCost/case $ | $ per +0.01 q |
|---|---|---|---|---|
| writer | ocg/mimo-v2.6-flash | +0.00 | +0.000007 | n/a (no quality gain) |
| writer | ocg/qwen3.8-flash | +0.00 | +0.000056 | n/a (no quality gain) |
| writer | ocg/glm-5.3-flash | +0.06 | +0.000052 | 0.000008 |
| writer | ocg/deepseek-v4.1-flash | +0.00 | +0.000012 | n/a (no quality gain) |
| analyst | ocg/mimo-v2.6-flash | +0.17 | -0.000011 | -0.000001 |
| analyst | ocg/qwen3.8-flash | +0.00 | -0.000024 | n/a (no quality gain) |
| analyst | ocg/glm-5.3-flash | +0.00 | +0.000039 | n/a (no quality gain) |
| analyst | ocg/deepseek-v4.1-flash | +0.00 | -0.000004 | n/a (no quality gain) |
| assessor | ocg/mimo-v2.6-flash | +0.25 | +0.000006 | 0.000000 |
| assessor | ocg/qwen3.8-flash | +0.00 | -0.000008 | n/a (no quality gain) |
| assessor | ocg/glm-5.3-flash | +0.12 | +0.000052 | 0.000004 |
| assessor | ocg/deepseek-v4.1-flash | +0.12 | +0.000050 | 0.000004 |

## Pareto frontier per node (quality vs cost)

**writer**: mimo-v2.6-flash/low (q=1.00, $0.00369)
**analyst**: mimo-v2.6-flash/xhigh (q=1.00, $0.00291)
**assessor**: mimo-v2.6-flash/low (q=0.50, $0.00364) → mimo-v2.6-flash/high (q=0.62, $0.00367) → mimo-v2.6-flash/xhigh (q=0.75, $0.00369)

Validity-adjusted frontier (quality × validity — a cell that fails cases is not cheap at any price):

**writer**: mimo-v2.6-flash/low (q·v=1.00, $0.00369)
**analyst**: mimo-v2.6-flash/xhigh (q·v=0.83, $0.00291) → glm-5.3-flash/minimal (q·v=1.00, $0.00322)
**assessor**: mimo-v2.6-flash/low (q·v=0.44, $0.00364) → mimo-v2.6-flash/high (q·v=0.62, $0.00367) → mimo-v2.6-flash/xhigh (q·v=0.75, $0.00369)

## Saturation and validity

- **writer**: quality 0.91–1.00; discriminates. validity 88–100%.
- **analyst**: quality 0.83–1.00; discriminates. validity 67–100%.
- **assessor**: quality 0.50–0.75; discriminates. validity 75–100%.
- Saturated cells (quality 1.00 at EVERY effort level of that model+node): qwen3.8-flash/analyst, glm-5.3-flash/analyst, deepseek-v4.1-flash/writer, deepseek-v4.1-flash/analyst.
- `reasoning_effort` inert (identical/flat reasoning tokens across levels): none.
- `reasoning_effort` scaling monotonically: glm-5.3-flash, mimo-v2.6-flash; noisy (varies, not monotone): deepseek-v4.1-flash, mimo-v2.6-flash, qwen3.8-flash.
- Charts skipped: matplotlib not installed in system python3 or the repo .venv.
