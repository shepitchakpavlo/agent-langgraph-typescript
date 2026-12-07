# RAGAS ceiling probe — 6 questions, 4 generator configs + reference control

Dataset: `src/ragas/test-dataset.ts` questions 0-5 (`EVAL_OFFSET=0`, 6 samples).
Judge: `ocg/deepseek-v4.1-flash` for A-D (same as `.env` `EVAL_MODEL`); swap tested separately.
Eval cache bypassed: graph invoked directly (`app.invoke`), scoring via `score.py` with an explicit judge.
No changes to `.env`, `src/`, `ragas/` or `package.json`; no commits.

## Scores (mean over scored samples; nulls excluded, never counted as 0)

| cell | generator | judge | n | faithfulness | answer_relevancy | context_precision | context_recall | mean4 | unscored | ans chars | graph ok | wall | gen $ | $/sample | judge $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | per-node (.env) | ocg/deepseek-v4.1-flash | 5 | 0.958 | 0.890 | 0.900 | 1.000 | 0.937 | 0 | 1585 | 5/6 | 148s | 0.032 | 0.0065 | 0.037 |
| B | ocg/gpt-5.6-luna | ocg/deepseek-v4.1-flash | 6 | 0.922 | 0.916 | 1.000 | 1.000 | 0.960 | 0 | 1022 | 6/6 | 49s | 0.028 | 0.0047 | 0.031 |
| C | ocg/kimi-k3 | ocg/deepseek-v4.1-flash | 6 | 0.965 | 0.886 | 0.917 | 1.000 | 0.942 | 0 | 992 | 6/6 | 123s | 0.808 | 0.1346 | 0.039 |
| D | ocg/glm-5.3 | ocg/deepseek-v4.1-flash | 6 | 0.964 | 0.840 | 1.000 | 1.000 | 0.951 | 0 | 1174 | 6/6 | 112s | 0.234 | 0.0390 | 0.030 |
| REF | dataset reference answers | ocg/deepseek-v4.1-flash | 6 | 0.822 | 0.927 | 0.903 | 0.833 | 0.871 | 0 | 159 | 6/6 | 0s | 0.000 | 0.0000 | 0.025 |

Verification status counts: A {"skipped": 2, "unknown": 1, "verified": 3}; B {"skipped": 1, "unverified": 2, "verified": 3}; C {"skipped": 3, "unverified": 2, "verified": 1}; D {"skipped": 1, "verified": 5}; REF {"reference": 6}

Token usage (generator in/out · judge in/out): A 180766/8819 · 142132/26119; B 90808/8181 · 135201/17333; C 207422/12359 · 176413/21273; D 146291/6675 · 123977/19423; REF 0/0 · 148489/5223

## Per-sample scores

### A — per-node (.env)

| # | chars | verified | faith | relev | prec | recall |
|---|---|---|---|---|---|---|
| 0 | 1798 | verified | 1.000 | 0.971 | 1.000 | 1.000 |
| 2 | 1039 | skipped | 1.000 | 0.775 | 1.000 | 1.000 |
| 3 | 1462 | verified | 0.969 | 0.838 | 1.000 | 1.000 |
| 4 | 2118 | skipped | 0.823 | 0.969 | 0.500 | 1.000 |
| 5 | 1508 | verified | 1.000 | 0.900 | 1.000 | 1.000 |

### B — ocg/gpt-5.6-luna

| # | chars | verified | faith | relev | prec | recall |
|---|---|---|---|---|---|---|
| 0 | 1431 | unverified | 0.931 | 0.932 | 1.000 | 1.000 |
| 1 | 693 | verified | 0.947 | 0.970 | 1.000 | 1.000 |
| 2 | 1263 | unverified | 0.655 | 0.832 | 1.000 | 1.000 |
| 3 | 1218 | verified | 1.000 | 0.963 | 1.000 | 1.000 |
| 4 | 771 | skipped | 1.000 | 0.936 | 1.000 | 1.000 |
| 5 | 756 | verified | 1.000 | 0.860 | 1.000 | 1.000 |

### C — ocg/kimi-k3

| # | chars | verified | faith | relev | prec | recall |
|---|---|---|---|---|---|---|
| 0 | 1284 | unverified | 0.895 | 0.971 | 0.917 | 1.000 |
| 1 | 773 | skipped | 1.000 | 0.851 | 1.000 | 1.000 |
| 2 | 1087 | skipped | 0.941 | 0.727 | 1.000 | 1.000 |
| 3 | 967 | unverified | 0.955 | 0.816 | 0.583 | 1.000 |
| 4 | 1044 | skipped | 1.000 | 0.952 | 1.000 | 1.000 |
| 5 | 801 | verified | 1.000 | 1.000 | 1.000 | 1.000 |

### D — ocg/glm-5.3

| # | chars | verified | faith | relev | prec | recall |
|---|---|---|---|---|---|---|
| 0 | 1248 | verified | 0.906 | 0.939 | 1.000 | 1.000 |
| 1 | 1244 | verified | 0.964 | 0.777 | 1.000 | 1.000 |
| 2 | 926 | verified | 0.944 | 0.701 | 1.000 | 1.000 |
| 3 | 1392 | verified | 0.971 | 0.772 | 1.000 | 1.000 |
| 4 | 1061 | skipped | 1.000 | 0.962 | 1.000 | 1.000 |
| 5 | 1175 | verified | 1.000 | 0.887 | 1.000 | 1.000 |

### REF — dataset reference answers

| # | chars | verified | faith | relev | prec | recall |
|---|---|---|---|---|---|---|
| 0 | 163 | reference | 1.000 | 0.916 | 0.833 | 1.000 |
| 1 | 155 | reference | 1.000 | 0.903 | 1.000 | 1.000 |
| 2 | 164 | reference | 0.600 | 0.890 | 1.000 | 1.000 |
| 3 | 152 | reference | 1.000 | 0.854 | 0.583 | 1.000 |
| 4 | 167 | reference | 1.000 | 1.000 | 1.000 | 1.000 |
| 5 | 153 | reference | 0.333 | 1.000 | 1.000 | 0.000 |

## Judge swap (same answers/contexts, no graph rerun)

| cell | judge | faithfulness | answer_relevancy | context_precision | context_recall |
|---|---|---|---|---|---|
| A | deepseek-v4.1-flash | 0.958 | 0.890 | 0.900 | 1.000 |
| A | gpt-5.6-luna@high | 0.953 | 0.870 | 0.900 | 1.000 |
| B | deepseek-v4.1-flash | 0.922 | 0.916 | 1.000 | 1.000 |
| B | gpt-5.6-luna@high | 0.889 | 0.860 | 1.000 | 1.000 |

Deltas (luna − flash): A {"faithfulness": -0.0049, "answer_relevancy": -0.0209, "context_precision": 0.0, "context_recall": 0.0}; B {"faithfulness": -0.0333, "answer_relevancy": -0.0557, "context_precision": 0.0, "context_recall": 0.0}

answer_relevancy vs answer length: Pearson r = 0.158 within graph cells (n=23); r = -0.087 with the short-answer REF cluster included (n=29); reference control r = 0.268 (n=6).

## Anomalies

- Cell A (current mix) lost sample 1: `researchAssessor` (qwen3.8-flash, effort high) returned an
  unparsable structured assessment (`Invalid structure returned from assessment`). Its means are over n=5.
- gpt-5.6-luna cannot run on stock `src/`: it rejects `temperature`, and `@langchain/openai` routes
  `gpt-5.6*` to `/v1/responses`, whose content blocks the writer turns into `[object Object]`.
  Cell B therefore used two transport shims (strip `temperature`, force chat-completions); a first
  unshimmed B run scored 0.000/0.000 and is not reported.
- `answer_relevancy` for cell B sample 2 (0.655 faithfulness) comes from a report that restates a claim
  the retrieved snippet does not carry; that is a writer grounding miss, not a judge artifact.
- context_recall is 1.000 in all four graph cells: the retrieved contexts are long (4-37k chars) enough
  that RAGAS matches every reference sentence. The metric cannot separate these configs.

## Verdict

1. **Nothing here reaches 1.0, and no generator choice will.** Ranked by 4-metric mean: luna@high 0.960, glm-5.3@high 0.951, kimi-k3@medium 0.942, current mix 0.937. The whole frontier spread is ~0.02 mean4.
2. **The ceiling is metric+judge-bound.** The dataset's own reference answers, paired with the dataset's
   own contexts, score 0.822 faithfulness / 0.927 relevancy / 0.903 precision / 0.833 recall (mean4 0.871) —
   *below* every graph config. Human ground truth cannot score 1.0 on this metric set, and the
   RAGAS faithfulness LLM-NLI disagrees with ~18% of statements even when the statement is the reference.
3. **context_precision/context_recall carry no signal.** Recall is 1.000 in all four graph cells (long
   retrieved contexts match every reference sentence); precision is 1.000 whenever the writer stays inside
   the context (B, D). Only faithfulness and answer_relevancy discriminate, and both cap around 0.92-0.97.
4. **answer_relevancy is not a length artifact.** r = 0.158 between length and relevancy within the graph cells (n=23, 700-2100 chars):
   slightly positive, i.e. longer reports do not lose relevancy. The cap is RAGAS's question-gen +
   embedding similarity, not verbosity: even 150-char human references
   average 0.927.
5. **Judge-bound: no, and the strict judge is stricter.** Re-scoring identical answers with
   gpt-5.6-luna@high moves faithfulness -0.005/-0.033 and relevancy -0.021/-0.056 (A/B) and leaves
   precision/recall untouched. Swapping the judge does not unlock higher scores; it lowers them.
6. **Cheapest config that gets closest: luna@high (B)** — 0.960 mean4, $0.0047 per question (~28% cheaper
   per sample than the current mix's $0.0065), and 29x cheaper than kimi-k3 ($0.1346). It is also the only
   cell that saturates precision while staying the fastest (49s for 6 questions). Caveat: it needs two
   transport shims; stock `src/` turns its content blocks into `[object Object]`.
7. **Interpretation caveat.** Graph answers outscore the human references because they are written *from*
   the retrieved context, which is exactly what faithfulness/precision reward. RAGAS here measures
   context-consistency, not correctness: raising it further means restating the retrieved snippets more
   literally, not researching better.

Total spend: $1.2649 (generator $1.1023 + judge $0.1626).
