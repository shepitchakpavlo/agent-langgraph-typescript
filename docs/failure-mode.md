# Failure mode — the search tool is dead, the run still ships

Captured on 2026-12-10 from the committed graph via `node dist/index.js "<question>"`, against a
live OpenAI-compatible provider, with the Tavily key at its plan limit:

```json
{"detail":{"error":"This request exceeds your plan's set usage limit."}}
```

Tavily answered `HTTP 432` to every `web_search`. Nothing below was edited by hand: the trace is
the `streamMode: "updates"` output and the report is `finalReport` from the final state.

**Question:** *"Compare LangGraph's ToolNode with a hand-written tool-calling loop: what does
ToolNode buy you, and what does it hide?"* — `mode: full`, 22 node updates, exit code 0.

## Trace

```
 1. supervisor       nextAgent, researcherAttempts
 2. researchAgent    researchData
 3. tools            —
 4. researchAgent    researchData
 5. tools            —
 6. researchAgent    researchData
 7. supervisor       nextAgent
[ASSESSOR] mode=full: Comparison requires synthesis of ToolNode benefits, hidden behavior, and trade-offs.
 8. researchAssessor mode, verificationStatus
 9. supervisor       nextAgent
10. analystAgent     synthesis
11. supervisor       nextAgent, writerAttempts
12. writerAgent      finalReport
13. supervisor       nextAgent
14. factCheckerAgent verificationStatus, factCheckReport
15. supervisor       nextAgent, researcherAttempts
16. researchAgent    researchData
17. tools            —
18. researchAgent    researchData
19. supervisor       nextAgent, researcherAttempts
20. researchAgent    researchData
[SUPERVISOR] Attempt caps hit (writer 1/3, researcher 3/3). Finishing unverified.
21. supervisor       nextAgent, verificationStatus
[FINISH] report 2775 chars, verification=unverified
22. finish           —
```

Three research dispatches, each returning a clean tool error to the model instead of an exception.
The fact-checker rejected the report (claims the research could not support), the supervisor spent
its researcher budget looking for data that the dead tool could not deliver, and then it stopped —
`writerAttempts` never spiralled, and `finish` still asserted a non-empty report.

## What the run produced

2775 characters, `verificationStatus: unverified`, and the limitation stated in the answer itself:

> **Research limitation:** live search failed due to the configured search service's usage limit.

Report body (abridged): a comparison table of `ToolNode` vs. a hand-written loop, `ToolNode`'s
guarantees (dispatch, argument validation, parallel execution, `ToolMessage` correlation,
`ToolRuntime` injection, `Command` support), what it hides (scheduling and ordering, failure
policy, call plumbing, state coupling, the policy gaps it does not cover), and the boundary that
matters: `ToolNode` executes tools, it does not own the agent loop.

## What this demonstrates

1. **A broken dependency is not a crashed run.** The tool returns `{error}` to the model; the
   graph degrades and still ends through `finish`.
2. **The exit is asserted, not assumed.** `requireFinalReport` throws on an empty report — this
   run had one, so it shipped, labelled `unverified` rather than `verified`.
3. **Caps are the loop guard.** `researcherAttempts 3/3` ended the retry loop; the alternative
   (unbounded "gather more data" on a dead tool) is an infinite run.
4. **The failure is legible.** Before the fetch rewrite in `src/tools/webSearch.ts`, a non-2xx
   made `@langchain/tavily` print the raw `Response` object to stdout — three of them, one per
   attempt, inside the trace. The tool now calls Tavily over plain `fetch`
   (`src/tools/webSearch.ts`) and maps a non-2xx to one line carrying the status:
   `Tavily HTTP 432: {"detail": ...}`.
