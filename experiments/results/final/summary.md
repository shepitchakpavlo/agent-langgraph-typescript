# Final matrix v2 — 4 cheap models × effort × 5 nodes × 3 reps

Cells: 45 (9 model-effort combos × 5 nodes), each run 3 times — 135 runs. Total list-cost: $0.7863. Grader: deterministic (`experiments/grade.ts`), no judge, no network.

Quality = weighted ground-truth coverage (per-case mean). Validity = share of cases structurally usable and asserting nothing forbidden. Mean ± sd is **across the 3 independent reps** (one process each); p50/p95 are means of the per-rep case percentiles. `q/$` = quality per dollar of suite cost.

Winner rule: cheapest cell within 0.03 quality of the node's best **and** validity ≥ 0.9; if none qualifies, best validity.

## writer

| model | effort | reps | n | quality (mean±sd, min..max) | validity | in | out | reasoning | cost $ | p50/p95 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 3 | 14 | 0.977 ± 0.011 (0.97..0.99) | 90% ± 4% | 43697 | 1894 | 730 | 0.00769 | 3459/6492 | 127 |
| ocg/deepseek-v4.1-flash | high | 3 | 14 | 0.983 ± 0.020 (0.96..1.00) | 95% ± 4% | 43697 | 1803 | 693 | 0.00764 | 4111/6272 | 129 |
| ocg/deepseek-v4.1-flash | max | 3 | 14 | 0.936 ± 0.017 (0.92..0.95) | 93% ± 0% | 43697 | 2298 | 1127 | 0.00793 | 2271/4437 | 118 |
| ocg/glm-5.3-flash | minimal | 3 | 14 | 0.946 ± 0.021 (0.92..0.96) | 100% ± 0% | 43236 | 911 | 63 | 0.00694 | 917/3055 | 136 |
| ocg/glm-5.3-flash | xhigh | 3 | 14 | 0.960 ± 0.025 (0.94..0.99) | 100% ± 0% | 43236 | 2003 | 975 | 0.00749 | 1835/3984 | 128 |
| ocg/mimo-v2.6-flash | low | 3 | 14 | 0.965 ± 0.024 (0.94..0.99) | 93% ± 0% | 43344 | 2088 | 635 | 0.00665 | 5359/8922 | 145 |
| ocg/mimo-v2.6-flash | xhigh | 3 | 14 | 0.950 ± 0.029 (0.92..0.98) | 90% ± 8% | 43344 | 2099 | 653 | 0.00666 | 5423/9170 | 143 |
| ocg/qwen3.8-flash | none | 3 | 14 | 0.948 ± 0.024 (0.92..0.96) | 98% ± 4% | 44220 | 4412 | 3466 | 0.00871 | 3217/5398 | 109 |
| ocg/qwen3.8-flash | high | 3 | 14 | 0.975 ± 0.006 (0.97..0.98) | 90% ± 4% | 44220 | 3720 | 2681 | 0.00838 | 2574/4658 | 116 |

**Pareto** (quality vs mean cost): mimo-v2.6-flash/low (q=0.96, $0.00665) → deepseek-v4.1-flash/high (q=0.98, $0.00764)

**Best quality**: deepseek-v4.1-flash/high q=0.983, validity 95%, $0.00764

**Winner (cost-optimal under gate)**: mimo-v2.6-flash/low q=0.965, validity 93%, $0.00665 — within 0.03 of best quality (0.983) and validity >= 0.9

**Best cost-normalized quality**: mimo-v2.6-flash/low q=/$145.0 (q=0.965, $0.00665)

## analyst

| model | effort | reps | n | quality (mean±sd, min..max) | validity | in | out | reasoning | cost $ | p50/p95 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 3 | 11 | 0.919 ± 0.045 (0.87..0.96) | 67% ± 5% | 35705 | 4270 | 770 | 0.00792 | 6219/9673 | 116 |
| ocg/deepseek-v4.1-flash | high | 3 | 11 | 0.910 ± 0.009 (0.90..0.92) | 64% ± 9% | 35705 | 4147 | 802 | 0.00784 | 4642/8074 | 116 |
| ocg/deepseek-v4.1-flash | max | 3 | 11 | 0.891 ± 0.053 (0.83..0.93) | 79% ± 5% | 35705 | 5130 | 1621 | 0.00843 | 6269/13950 | 106 |
| ocg/glm-5.3-flash | minimal | 3 | 11 | 0.835 ± 0.004 (0.83..0.84) | 91% ± 0% | 34117 | 1579 | 0 | 0.00591 | 1838/7535 | 141 |
| ocg/glm-5.3-flash | xhigh | 3 | 11 | 0.836 ± 0.033 (0.80..0.87) | 79% ± 5% | 34117 | 3712 | 1580 | 0.00697 | 3199/8705 | 120 |
| ocg/mimo-v2.6-flash | low | 3 | 11 | 0.785 ± 0.068 (0.72..0.85) | 79% ± 10% | 33461 | 2874 | 767 | 0.00549 | 10252/17688 | 143 |
| ocg/mimo-v2.6-flash | xhigh | 3 | 11 | 0.744 ± 0.009 (0.74..0.75) | 73% ± 9% | 34500 | 3543 | 1283 | 0.00582 | 9388/51671 | 128 |
| ocg/qwen3.8-flash | none | 3 | 11 | 0.894 ± 0.031 (0.87..0.93) | 64% ± 0% | 35978 | 5647 | 2485 | 0.00805 | 4721/17950 | 111 |
| ocg/qwen3.8-flash | high | 3 | 11 | 0.854 ± 0.080 (0.79..0.95) | 67% ± 10% | 35978 | 6590 | 3554 | 0.00849 | 4990/24129 | 101 |

**Pareto** (quality vs mean cost): mimo-v2.6-flash/low (q=0.79, $0.00549) → glm-5.3-flash/minimal (q=0.83, $0.00591) → glm-5.3-flash/xhigh (q=0.84, $0.00697) → deepseek-v4.1-flash/high (q=0.91, $0.00784) → deepseek-v4.1-flash/none (q=0.92, $0.00792)

**Best quality**: deepseek-v4.1-flash/none q=0.919, validity 67%, $0.00792

**Winner (cost-optimal under gate)**: glm-5.3-flash/minimal q=0.835, validity 91%, $0.00591 — no cell met quality+validity gate; best validity (0.909)

**Best cost-normalized quality**: mimo-v2.6-flash/low q=/$143.0 (q=0.785, $0.00549)

## assessor

| model | effort | reps | n | quality (mean±sd, min..max) | validity | in | out | reasoning | cost $ | p50/p95 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 3 | 8 | 0.667 ± 0.072 (0.62..0.75) | 100% ± 0% | 26277 | 1358 | 815 | 0.00476 | 4510/8892 | 140 |
| ocg/deepseek-v4.1-flash | high | 3 | 8 | 0.625 ± 0.000 (0.62..0.62) | 100% ± 0% | 26277 | 1404 | 856 | 0.00478 | 4014/10099 | 131 |
| ocg/deepseek-v4.1-flash | max | 3 | 8 | 0.667 ± 0.072 (0.62..0.75) | 100% ± 0% | 26277 | 1475 | 925 | 0.00483 | 3126/9477 | 138 |
| ocg/glm-5.3-flash | minimal | 3 | 8 | 0.625 ± 0.000 (0.62..0.62) | 100% ± 0% | 25131 | 238 | 14 | 0.00389 | 1776/3334 | 161 |
| ocg/glm-5.3-flash | xhigh | 3 | 8 | 0.667 ± 0.072 (0.62..0.75) | 100% ± 0% | 25131 | 687 | 446 | 0.00411 | 2572/4151 | 162 |
| ocg/mimo-v2.6-flash | low | 3 | 8 | 0.667 ± 0.072 (0.62..0.75) | 96% ± 7% | 24618 | 1161 | 824 | 0.00377 | 5442/21757 | 177 |
| ocg/mimo-v2.6-flash | xhigh | 3 | 8 | 0.625 ± 0.000 (0.62..0.62) | 100% ± 0% | 24618 | 1076 | 766 | 0.00375 | 4210/23653 | 167 |
| ocg/qwen3.8-flash | none | 3 | 8 | 0.708 ± 0.072 (0.62..0.75) | 96% ± 7% | 26459 | 964 | 539 | 0.00442 | 2194/4542 | 160 |
| ocg/qwen3.8-flash | high | 3 | 8 | 0.750 ± 0.000 (0.75..0.75) | 100% ± 0% | 26459 | 1064 | 632 | 0.00447 | 2378/4775 | 168 |

**Pareto** (quality vs mean cost): mimo-v2.6-flash/xhigh (q=0.62, $0.00375) → mimo-v2.6-flash/low (q=0.67, $0.00377) → qwen3.8-flash/none (q=0.71, $0.00442) → qwen3.8-flash/high (q=0.75, $0.00447)

**Best quality**: qwen3.8-flash/high q=0.750, validity 100%, $0.00447

**Winner (cost-optimal under gate)**: qwen3.8-flash/high q=0.750, validity 100%, $0.00447 — within 0.03 of best quality (0.750) and validity >= 0.9

**Best cost-normalized quality**: mimo-v2.6-flash/low q=/$177.0 (q=0.667, $0.00377)

## factChecker

| model | effort | reps | n | quality (mean±sd, min..max) | validity | in | out | reasoning | cost $ | p50/p95 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 3 | 12 | 1.000 ± 0.000 (1.00..1.00) | 100% ± 0% | 41035 | 1432 | 330 | 0.00701 | 3313/5015 | 143 |
| ocg/deepseek-v4.1-flash | high | 3 | 12 | 0.972 ± 0.048 (0.92..1.00) | 100% ± 0% | 41035 | 1428 | 342 | 0.00701 | 3280/5379 | 139 |
| ocg/deepseek-v4.1-flash | max | 3 | 12 | 0.972 ± 0.048 (0.92..1.00) | 100% ± 0% | 41035 | 1446 | 370 | 0.00702 | 2932/5975 | 138 |
| ocg/glm-5.3-flash | minimal | 3 | 12 | 0.972 ± 0.048 (0.92..1.00) | 100% ± 0% | 39222 | 651 | 11 | 0.00621 | 1239/2121 | 157 |
| ocg/glm-5.3-flash | xhigh | 3 | 12 | 1.000 ± 0.000 (1.00..1.00) | 100% ± 0% | 39222 | 1506 | 871 | 0.00664 | 1462/2083 | 151 |
| ocg/mimo-v2.6-flash | low | 3 | 12 | 0.778 ± 0.048 (0.75..0.83) | 78% ± 5% | 38538 | 1277 | 540 | 0.00575 | 4152/8305 | 135 |
| ocg/mimo-v2.6-flash | xhigh | 3 | 12 | 0.667 ± 0.083 (0.58..0.75) | 67% ± 8% | 38535 | 1148 | 399 | 0.00572 | 4534/5739 | 117 |
| ocg/qwen3.8-flash | none | 3 | 12 | 0.889 ± 0.048 (0.83..0.92) | 100% ± 0% | 41277 | 2642 | 1574 | 0.00743 | 2869/4857 | 120 |
| ocg/qwen3.8-flash | high | 3 | 12 | 0.889 ± 0.048 (0.83..0.92) | 100% ± 0% | 41277 | 2864 | 1816 | 0.00754 | 2924/5930 | 118 |

**Pareto** (quality vs mean cost): mimo-v2.6-flash/xhigh (q=0.67, $0.00572) → mimo-v2.6-flash/low (q=0.78, $0.00575) → glm-5.3-flash/minimal (q=0.97, $0.00621) → glm-5.3-flash/xhigh (q=1.00, $0.00664)

**Best quality**: glm-5.3-flash/xhigh q=1.000, validity 100%, $0.00664

**Winner (cost-optimal under gate)**: glm-5.3-flash/minimal q=0.972, validity 100%, $0.00621 — within 0.03 of best quality (1.000) and validity >= 0.9

**Best cost-normalized quality**: glm-5.3-flash/minimal q=/$157.0 (q=0.972, $0.00621)

## researchAgent

| model | effort | reps | n | quality (mean±sd, min..max) | validity | in | out | reasoning | cost $ | p50/p95 ms | q/$ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ocg/deepseek-v4.1-flash | none | 3 | 6 | 0.811 ± 0.077 (0.77..0.90) | 100% ± 0% | 21313 | 593 | 194 | 0.00355 | 2484/4424 | 228 |
| ocg/deepseek-v4.1-flash | high | 3 | 6 | 0.833 ± 0.088 (0.73..0.90) | 83% ± 17% | 21313 | 777 | 198 | 0.00366 | 3208/6695 | 227 |
| ocg/deepseek-v4.1-flash | max | 3 | 6 | 0.811 ± 0.126 (0.67..0.90) | 94% ± 10% | 21313 | 790 | 272 | 0.00367 | 3262/6114 | 221 |
| ocg/glm-5.3-flash | minimal | 3 | 6 | 0.833 ± 0.058 (0.80..0.90) | 100% ± 0% | 20169 | 202 | 24 | 0.00313 | 883/2525 | 267 |
| ocg/glm-5.3-flash | xhigh | 3 | 6 | 0.800 ± 0.000 (0.80..0.80) | 100% ± 0% | 20169 | 241 | 81 | 0.00315 | 935/2519 | 254 |
| ocg/mimo-v2.6-flash | low | 3 | 6 | 0.822 ± 0.069 (0.77..0.90) | 94% ± 10% | 20032 | 475 | 203 | 0.00294 | 3675/5855 | 280 |
| ocg/mimo-v2.6-flash | xhigh | 3 | 6 | 0.756 ± 0.077 (0.67..0.80) | 100% ± 0% | 20032 | 456 | 215 | 0.00293 | 3652/7250 | 258 |
| ocg/qwen3.8-flash | none | 3 | 6 | 0.778 ± 0.019 (0.77..0.80) | 100% ± 0% | 21426 | 533 | 203 | 0.00346 | 1654/2278 | 225 |
| ocg/qwen3.8-flash | high | 3 | 6 | 0.767 ± 0.000 (0.77..0.77) | 100% ± 0% | 21426 | 531 | 199 | 0.00346 | 1706/2254 | 221 |

**Pareto** (quality vs mean cost): mimo-v2.6-flash/xhigh (q=0.76, $0.00293) → mimo-v2.6-flash/low (q=0.82, $0.00294) → glm-5.3-flash/minimal (q=0.83, $0.00313)

**Best quality**: glm-5.3-flash/minimal q=0.833, validity 100%, $0.00313

**Winner (cost-optimal under gate)**: mimo-v2.6-flash/low q=0.822, validity 94%, $0.00294 — within 0.03 of best quality (0.833) and validity >= 0.9

**Best cost-normalized quality**: mimo-v2.6-flash/low q=/$280.0 (q=0.822, $0.00294)

## Effort slopes (lowest → highest level, 3-rep means)

`trend`: **negative** = highest level below lowest by more than the noise floor; **monotone** = non-decreasing at every step and above the floor; **noisy** = |Δ| ≤ noise floor (sd across reps / √3).

| node | model | levels | quality by level | Δquality | reasoning/case | Δreasoning | trend |
|---|---|---|---|---|---|---|---|
| writer | ocg/mimo-v2.6-flash | low/xhigh | 0.96 → 0.95 | -0.015 | 45/47 | +1 | noisy |
| writer | ocg/qwen3.8-flash | none/high | 0.95 → 0.97 | +0.027 | 248/191 | -56 | monotone |
| writer | ocg/glm-5.3-flash | minimal/xhigh | 0.95 → 0.96 | +0.014 | 5/70 | +65 | monotone |
| writer | ocg/deepseek-v4.1-flash | none/high/max | 0.98 → 0.98 → 0.94 | -0.041 | 52/49/80 | +28 | negative |
| analyst | ocg/mimo-v2.6-flash | low/xhigh | 0.79 → 0.74 | -0.041 | 70/117 | +47 | negative |
| analyst | ocg/qwen3.8-flash | none/high | 0.89 → 0.85 | -0.040 | 226/323 | +97 | negative |
| analyst | ocg/glm-5.3-flash | minimal/xhigh | 0.83 → 0.84 | +0.001 | 0/144 | +144 | noisy |
| analyst | ocg/deepseek-v4.1-flash | none/high/max | 0.92 → 0.91 → 0.89 | -0.028 | 70/73/147 | +77 | negative |
| assessor | ocg/mimo-v2.6-flash | low/xhigh | 0.67 → 0.62 | -0.042 | 103/96 | -7 | negative |
| assessor | ocg/qwen3.8-flash | none/high | 0.71 → 0.75 | +0.042 | 67/79 | +12 | monotone |
| assessor | ocg/glm-5.3-flash | minimal/xhigh | 0.62 → 0.67 | +0.042 | 2/56 | +54 | monotone |
| assessor | ocg/deepseek-v4.1-flash | none/high/max | 0.67 → 0.62 → 0.67 | +0.000 | 102/107/116 | +14 | noisy |
| factChecker | ocg/mimo-v2.6-flash | low/xhigh | 0.78 → 0.67 | -0.111 | 45/33 | -12 | negative |
| factChecker | ocg/qwen3.8-flash | none/high | 0.89 → 0.89 | +0.000 | 131/151 | +20 | noisy |
| factChecker | ocg/glm-5.3-flash | minimal/xhigh | 0.97 → 1.00 | +0.028 | 1/73 | +72 | monotone |
| factChecker | ocg/deepseek-v4.1-flash | none/high/max | 1.00 → 0.97 → 0.97 | -0.028 | 28/28/31 | +3 | negative |
| researchAgent | ocg/mimo-v2.6-flash | low/xhigh | 0.82 → 0.76 | -0.067 | 34/36 | +2 | negative |
| researchAgent | ocg/qwen3.8-flash | none/high | 0.78 → 0.77 | -0.011 | 34/33 | -1 | negative |
| researchAgent | ocg/glm-5.3-flash | minimal/xhigh | 0.83 → 0.80 | -0.033 | 4/14 | +10 | negative |
| researchAgent | ocg/deepseek-v4.1-flash | none/high/max | 0.81 → 0.83 → 0.81 | +0.000 | 32/33/45 | +13 | noisy |

## Noise / sensitivity

- Grading is deterministic, so every rep difference is model sampling. Cells whose 3 reps disagree by >0.10 quality: **13**.
  - analyst · mimo-v2.6-flash/low: [0.717, 0.853, 0.786] (spread 0.14)
  - analyst · qwen3.8-flash/high: [0.823, 0.794, 0.945] (spread 0.15)
  - assessor · deepseek-v4.1-flash/none: [0.75, 0.625, 0.625] (spread 0.12)
  - assessor · deepseek-v4.1-flash/max: [0.75, 0.625, 0.625] (spread 0.12)
  - assessor · glm-5.3-flash/xhigh: [0.625, 0.625, 0.75] (spread 0.12)
  - assessor · mimo-v2.6-flash/low: [0.75, 0.625, 0.625] (spread 0.12)
  - assessor · qwen3.8-flash/none: [0.75, 0.75, 0.625] (spread 0.12)
  - factChecker · mimo-v2.6-flash/xhigh: [0.667, 0.75, 0.583] (spread 0.17)
  - researchAgent · deepseek-v4.1-flash/none: [0.767, 0.9, 0.767] (spread 0.13)
  - researchAgent · deepseek-v4.1-flash/high: [0.9, 0.733, 0.867] (spread 0.17)
  - researchAgent · deepseek-v4.1-flash/max: [0.867, 0.9, 0.667] (spread 0.23)
  - researchAgent · mimo-v2.6-flash/low: [0.8, 0.9, 0.767] (spread 0.13)
  - researchAgent · mimo-v2.6-flash/xhigh: [0.667, 0.8, 0.8] (spread 0.13)
- Cells with a validity spread across reps: 19.
  - writer · deepseek-v4.1-flash/none: [0.857, 0.929, 0.929]
  - writer · deepseek-v4.1-flash/high: [0.929, 0.929, 1.0]
  - writer · mimo-v2.6-flash/xhigh: [1.0, 0.857, 0.857]
  - writer · qwen3.8-flash/none: [0.929, 1.0, 1.0]
  - writer · qwen3.8-flash/high: [0.929, 0.929, 0.857]
  - analyst · deepseek-v4.1-flash/none: [0.636, 0.727, 0.636]
  - analyst · deepseek-v4.1-flash/high: [0.636, 0.727, 0.545]
  - analyst · deepseek-v4.1-flash/max: [0.727, 0.818, 0.818]
  - analyst · glm-5.3-flash/xhigh: [0.818, 0.818, 0.727]
  - analyst · mimo-v2.6-flash/low: [0.727, 0.909, 0.727]
  - analyst · mimo-v2.6-flash/xhigh: [0.818, 0.636, 0.727]
  - analyst · qwen3.8-flash/high: [0.727, 0.545, 0.727]
  - assessor · mimo-v2.6-flash/low: [1.0, 1.0, 0.875]
  - assessor · qwen3.8-flash/none: [1.0, 1.0, 0.875]
  - factChecker · mimo-v2.6-flash/low: [0.75, 0.75, 0.833]
  - factChecker · mimo-v2.6-flash/xhigh: [0.667, 0.75, 0.583]
  - researchAgent · deepseek-v4.1-flash/high: [1.0, 0.667, 0.833]
  - researchAgent · deepseek-v4.1-flash/max: [0.833, 1.0, 1.0]
  - researchAgent · mimo-v2.6-flash/low: [1.0, 1.0, 0.833]
- Cases that were not unanimous across reps (natural stochasticity of a single cell): 115.

