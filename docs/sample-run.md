# Sample run — one unedited end-to-end execution

Captured on 2026-12-09 from the committed graph in `src/graph.ts`. Nothing below was
edited by hand: the node sequence is the `streamMode: "updates"` output, and the report
is the `finalReport` field of the final state, printed as returned.

**Environment:** Node v22.23.1 · model `ocg/gpt-5.6-luna` for all five LLM nodes
(`LLM_MODEL` fallback from `.env` is overridden per node) ·
`verificationStatus: verified` · 33.7 s wall clock · `mode: full` · `recursionLimit: 50`.

**Question:** *"Compare LangGraph's ToolNode with a hand-written tool-calling loop: what
does ToolNode buy you, and what does it hide?"*

## Node execution sequence

Recorded in the order LangGraph emitted each node update, with the state keys that node wrote.

| # | Node | Keys written | Observed payload |
|---|------|--------------|------------------|
| 1 | `supervisor` | `nextAgent`, `researcherAttempts` | `researchAgent`, attempts 1 |
| 2 | `researchAgent` | `messages`, `researchData` | tool call `query_memory` |
| 3 | `tools` | `messages` | `query_memory` result, 2697 chars |
| 4 | `researchAgent` | `messages`, `researchData` | tool call `web_search` |
| 5 | `tools` | `messages` | `web_search` result, 8569 chars |
| 6 | `researchAgent` | `messages`, `researchData` | tool call `save_to_memory` |
| 7 | `tools` | `messages` | `save_to_memory` result, 81 chars (dedupe skip) |
| 8 | `researchAgent` | `messages`, `researchData` | no tool calls, ends the tool loop |
| 9 | `supervisor` | `nextAgent` | `researchAssessor` |
| 10 | `researchAssessor` | `mode`, `verificationStatus` | `full`, `pending` |
| 11 | `supervisor` | `nextAgent` | `analystAgent` |
| 12 | `analystAgent` | `synthesis`, `messages` | structured summary |
| 13 | `supervisor` | `nextAgent`, `writerAttempts` | `writerAgent`, attempts 1 |
| 14 | `writerAgent` | `finalReport`, `messages` | 1944-char report |
| 15 | `supervisor` | `nextAgent` | `factCheckerAgent` |
| 16 | `factCheckerAgent` | `verificationStatus`, `factCheckReport`, `messages` | `verified`, no failed claims |
| 17 | `supervisor` | `nextAgent` | `FINISH` |
| 18 | `finish` | — | exits to `END` |

The researcher needed three tool rounds — memory lookup, then web search, then an attempted
memory write that dedupe skipped (the 81-char "already present" reply) — before the model emitted
a message with no tool calls. The assessor chose the
`full` pipeline on its first pass, and the fact-checker accepted the report without a
repair loop, so the writer ran exactly once.

## Final report

````markdown
`ToolNode` buys standard tool orchestration. A hand-written loop buys control. ToolNode is convenience, not a security or transaction boundary.

### ToolNode provides

- Tool lookup and registered-tool validation.
- Model-argument validation.
- Parallel execution of multiple tool calls.
- `ToolMessage` creation with matching `tool_call_id`.
- Configurable error handling.
- `ToolRuntime` injection: state, context, store, `tool_call_id`, stream writer.
- `Command` support for state updates and routing.
- Tool-call wrappers and custom `messages_key`.

Typical flow:

```text
AIMessage(tool_calls) → ToolNode → ToolMessage(s) → model
```

### ToolNode hides

- Scheduling and concurrency semantics.
- Result ordering.
- Exception translation.
- Tool visibility scope: only state passed to `ToolNode` is available. Passing `{"messages": ...}` hides other state fields.
- State merge behavior: reducers combine updates; no reducer means last-write-wins.
- Partial-failure behavior.
- Framework-specific config and async execution.

Current error default: catches `ToolInvocationError` and returns model-facing text; re-raises other exceptions. `handle_tool_errors=True` catches all with the default template. Custom strings, callables, exception types, or tuples are supported.

### Hand-written loop

Use it when you need exact control over:

- Sequential execution or custom ordering.
- Authorization and approval.
- Timeouts, retries, rate limits.
- Idempotency and side effects.
- Transactions or compensation.
- Custom error policy, auditing, redaction.
- Tool selection beyond model-provided calls.

Use `ToolNode` for conventional tools and graph-native workflows. Hand-write execution when tool behavior is business-critical or side-effect-heavy.

Sources: [ToolNode reference](https://reference.langchain.com/python/langgraph.prebuilt/tool_node), [LangGraph workflows](https://docs.langchain.com/oss/python/langgraph/workflows-agents).
````

## What this run shows

The supervisor opened with `researchAgent`, and the tool loop ran `query_memory`,
`web_search` and `save_to_memory` across three `tools` hops before the researcher stopped
calling tools — so the run exercised `ToolNode` itself, not a shortcut around it. The
`researchAssessor` chose the `full` path, which means the analyst and the fact-checker both
executed: the report went through synthesis, was written once, and came back
`verificationStatus: verified` with an empty `failedClaims` array, so the writer was never
re-dispatched. Eighteen node executions, one writer attempt, one researcher attempt cycle,
and a clean exit through `finish`.

A note on the step budget: `recursionLimit` is a hard stop. Running past it throws a
`GraphRecursionError` — the graph does not get to finish, verified or otherwise. The run above
uses 50, the project's `GRAPH_CONFIG.recursionLimit` default. `verificationStatus: unverified`
comes from the attempt caps (`maxAttempts`), not from the step budget: the caps force a finish
with whatever report exists.
