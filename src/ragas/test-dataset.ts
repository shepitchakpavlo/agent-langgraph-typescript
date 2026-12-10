import type { RagasSample } from "./adapter";

/**
 * RAGAS question set. `run-evaluation.ts` sends only `question` to the graph and
 * scores the produced report against `reference`, so those two fields are the whole
 * contract; `test-dataset.test.ts` enforces the shape.
 */
export const testDataset: RagasSample[] = [
  // single-source facts a research run can confirm from retrieved pages
  {
    question:
      "How does LangGraph persist graph state between separate invocations of the same thread?",
    reference:
      "LangGraph compiles a graph with a checkpointer that saves a snapshot of the state after each super-step, keyed by thread identifier. Resuming the same thread loads the latest checkpoint and continues from the saved channel values instead of starting over. This enables durable execution, replay of earlier steps, and resuming interrupted runs.",
  },
  {
    question:
      "What is the role of a reducer annotation when defining channels in a LangGraph state schema?",
    reference:
      "A reducer annotation tells LangGraph how to merge a node's returned value into the existing channel value instead of overwriting it. The default behavior replaces the stored value, while a reducer such as an append function accumulates items across node executions. Reducers therefore control how sequential or concurrent updates to the same state key combine.",
  },
  {
    question:
      "What does LangGraph's ToolNode do with the tool calls contained in an assistant message?",
    reference:
      "ToolNode reads the tool calls attached to the last assistant message, invokes the matching tool for each call, and returns one ToolMessage per call carrying the tool output together with the identifier of the call it answers. The graph routes those messages back to the model so it can continue reasoning with the results.",
  },
  {
    question:
      "How does function calling let a language model request that an application execute a tool?",
    reference:
      "With function calling, the model receives tool definitions as JSON schemas and replies with a structured call naming a tool and supplying arguments instead of plain text. The host application parses the call, runs the function itself, and returns the output in a new message. The model never executes code; it only emits the request.",
  },
  {
    question:
      "What does a strict JSON schema response format guarantee, and what does forced function calling require instead?",
    reference:
      "A strict JSON schema response format constrains the decoder so the message content parses as JSON that validates against the supplied schema, which removes post-hoc repair for models that support it. Providers that implement only part of the protocol ignore the parameter or return empty content, so clients fall back to forced function calling, where the model must emit a call named after the declared tool and the client parses and validates the arguments. Function calling on its own does not guarantee schema conformance, so the client still validates and retries.",
  },
  {
    question:
      "What is the difference between JSON mode and schema-constrained structured output in chat completion APIs?",
    reference:
      "JSON mode only guarantees that the returned text parses as valid JSON; it does not constrain which keys or value types appear. Schema-constrained structured output additionally enforces a supplied schema, so the decoded object matches the declared fields and types. Applications that need reliable typed records use the schema-constrained form, while JSON mode suffices for free-form JSON payloads.",
  },
  {
    question:
      "What is the difference between token streaming and streaming graph state updates in LangGraph?",
    reference:
      "Token streaming pushes increments of the model's generated text as they arrive, which suits chat interfaces that render partial output. Streaming graph state updates emits the values a node writes to state after it finishes, which suits progress reporting and debugging of multi-step workflows. LangGraph exposes both through its stream method, selected by the requested stream mode.",
  },
  {
    question: "Why does server-sent events suit streaming tokens from an LLM over plain HTTP?",
    reference:
      "Server-sent events keep one HTTP response open and push a sequence of text frames from server to client, matching the one-way flow of generated tokens. The browser EventSource interface reconnects automatically after a drop and parses each frame as it arrives, so the client appends deltas to the transcript without polling.",
  },
  {
    question:
      "What does an approximate nearest neighbour index trade away in exchange for faster vector search?",
    reference:
      "An approximate nearest neighbour index skips part of the search space, so it returns a close neighbour with high probability rather than the exact nearest one. The gain is a large reduction in comparisons and memory access per query, which lets search scale to many vectors. Recall against exact search measures what the approximation gives up.",
  },
  {
    question:
      "Why must a query be embedded with the same model that produced the document vectors in a vector store?",
    reference:
      "Each embedding model defines its own coordinate space, so vectors from different models are not comparable even when they share dimensionality. A query embedded with a different model lands in an unrelated space and its nearest neighbours are meaningless. Keeping the query and document models identical, or re-embedding the corpus, preserves retrieval quality.",
  },
  {
    question: "What is cosine similarity measuring between two embedding vectors?",
    reference:
      "Cosine similarity measures the cosine of the angle between two vectors, computed as their dot product divided by the product of their magnitudes. It uses direction only and ignores vector length, returning one for identical directions, zero for orthogonal vectors, and minus one for opposite directions. Retrieval systems use it as a similarity score between a query and document embeddings.",
  },
  {
    question:
      "Why does splitting documents into overlapping chunks improve retrieval in a RAG pipeline?",
    reference:
      "Overlap duplicates the boundary region, so a passage that straddles a chunk edge is recoverable intact from one of the two neighbouring chunks instead of being lost at the seam, provided the overlap is at least as long as the straddling passage. It also softens the mismatch between an arbitrary chunk boundary and the passage that answers a query, at the cost of a larger index and duplicated retrieval.",
  },
  {
    question:
      "How does recursive character splitting decide where to cut a long document into chunks?",
    reference:
      "Recursive character splitting tries a prioritized list of separators, by default paragraph breaks, then line breaks, then spaces, then individual characters. It splits on the highest-priority separator present, recurses into any fragment still over the size limit with the next separator, and merges adjacent short fragments up to the size limit with the configured overlap. This keeps related text together whenever the document structure allows.",
  },
  {
    question:
      "What distinguishes context precision from context recall when scoring a retrieval augmented generation pipeline?",
    reference:
      "Context recall asks whether the retrieved passages contain everything the reference answer needs, so it penalizes missing evidence. Context precision asks whether the retrieved passages that were actually useful rank near the top, so it penalizes noise and poor ordering. A pipeline can score well on one and badly on the other, which is why the two are reported separately.",
  },
  {
    question:
      "How is faithfulness computed for a retrieval augmented generation answer in the RAGAS framework?",
    reference:
      "Faithfulness decomposes the generated answer into individual claims and checks each claim against the retrieved context. The score is the proportion of claims that the context supports, so an answer that adds facts absent from the retrieved passages scores lower even when those facts are true.",
  },
  {
    question: "How does RAGAS estimate answer relevancy without a human written reference answer?",
    reference:
      "Answer relevancy works by generating several questions from the produced answer and measuring the mean cosine similarity between their embeddings and the embedding of the original question. An answer that addresses the question directly yields generated questions close to it, while a rambling or off-topic answer yields questions that drift away. The metric therefore needs only the question and the answer.",
  },
  {
    question: "How does semantic caching differ from exact match caching for repeated LLM queries?",
    reference:
      "Exact match caching returns a stored response only when the incoming request is identical to a previous one. Semantic caching embeds the request and returns a stored response whose embedding falls within a similarity threshold, so paraphrases hit the cache. That wider hit rate comes with a risk of serving an answer to a question that is similar in wording but different in intent.",
  },
  {
    question:
      "Why does placing stable instructions at the start of a prompt improve prompt prefix caching?",
    reference:
      "Prompt prefix caching stores the computed attention state for a leading span of tokens and reuses it when a later request begins with the same span. Providers match the longest identical prefix, so putting fixed instructions and examples first lets many requests share that work. Variable content belongs at the end, where a change invalidates only the suffix.",
  },
  {
    question:
      "What does distributed tracing add to logging when debugging a multi-step LLM application?",
    reference:
      "A trace records the whole path of a request as nested spans, each with timing, inputs, and outputs, so the relation between a graph node, a model call, and a tool call is explicit. Logs record individual events without that structure. Tracing therefore shows where latency accumulates and which step produced a faulty value, which line-oriented logs cannot express.",
  },
  {
    question:
      "How should tool calls in an agent be made safe to retry when a step fails partway through?",
    reference:
      "Retries are safe only when each tool call is idempotent or carries a stable key the downstream system can deduplicate on. Read-only tools such as search retry freely; writes need an explicit operation identifier recorded in state so a replayed node does not create a second record. The retry policy should also separate transient failures, which deserve backoff, from permanent ones, which should fail fast and surface to the router. The cost is bookkeeping in state; the alternative is duplicated side effects that no retry can undo.",
  },
  {
    question:
      "Where should a human checkpoint sit in an autonomous research pipeline that occasionally takes irreversible actions?",
    reference:
      "Place the checkpoint immediately before the irreversible action, not at the start of the run, so the human reviews the concrete proposal rather than an abstract plan. Interrupting at the tool boundary lets the graph persist its state, wait for approval, and resume from the checkpoint, with the interrupted node re-executed from its start. Early approval gates add friction without real oversight, because the reviewer cannot foresee what the agent will decide later. Keep the pause narrow, present the pending call with its inputs, and let everything reversible run unattended.",
  },
  // comparison, trade-off and diagnosis: needs the analyst + fact-check path
  {
    question:
      "When does splitting research into a supervisor with specialised agents beat a single agent with many tools?",
    reference:
      "A supervisor earns its complexity when subtasks need different tools, prompts, or verification steps that conflict inside one context window. Splitting isolates failure and lets each node be tested and retried independently. A single agent with many tools is simpler to debug and cheaper per step, and it handles short tasks without the overhead of routing. Choose the supervisor when task length and verification depth justify the added hops; otherwise keep one agent and fewer moving parts.",
  },
  {
    question:
      "How does a hierarchical supervisor compare with a flat supervisor when a pipeline grows past a handful of agents?",
    reference:
      "A flat supervisor routes every agent and accumulates every hand-off decision in one prompt, which becomes brittle as the roster grows. Hierarchy groups specialists under sub-supervisors so each router reasons over a smaller, coherent set of options and its prompt stays stable. The cost is extra hops and more state to carry across levels, which slows debugging and obscures where a bad decision originated. Escalate to hierarchy when roster size or per-agent specialisation outgrows what one router can reliably choose between.",
  },
  {
    question:
      "Should a research supervisor route from explicit pipeline state or leave the next-agent choice to the model?",
    reference:
      "Routing from explicit state makes the pipeline reproducible and testable, because the next step is a deterministic function of accumulated progress and attempt counters. Model discretion adapts when the task deviates from the expected path but produces non-reproducible runs that are hard to regression-test and easy to loop. The durable design encodes the normal path as state transitions and reserves model judgement for genuinely ambiguous branches, such as whether evidence is sufficient. That split keeps most runs auditable while retaining flexibility.",
  },
  {
    question:
      "What is the safest way to decide a research pipeline is finished so the supervisor does not loop?",
    reference:
      "Termination belongs in explicit state rather than in an agent prose: track whether research, analysis, and verification each completed, and let the router end only when every required stage is satisfied. Relying on an agent to declare itself done invites loops, because a model asked to judge completion tends to ask for one more pass. The trade-off is a rigid completion contract that can cut off genuine extra work, which is preferable to unbounded spend.",
  },
  {
    question:
      "A research graph keeps re-running the fact-checker past its retry budget; where should the fix live?",
    reference:
      "The budget must be state, incremented by the node that consumes it and enforced by the router, not by instructions in a prompt. If the counter lives only in message text or in the checker's own judgement, every hop through the supervisor resets the picture and the loop survives. Enforce the cap in the conditional edge so the transition back to the writer or to completion is deterministic once the count is exhausted. Prompt-level warnings complement the mechanism but cannot replace it, because they depend on the model obeying them.",
  },
  {
    question:
      "Why does a multi-agent pipeline gradually lose track of the original question, and how should that drift be prevented?",
    reference:
      "Drift comes from each node summarising or rewriting context, so the original constraint weakens with every hand-off and later agents optimise for the latest message instead of the user's goal. The durable fix keeps the original request in a dedicated state field that no node overwrites, and has downstream agents read it alongside their local instructions. Summarisation stays for intermediate artifacts, but the anchor stays verbatim. The cost is a slightly larger prompt; the benefit is that verification is judged against the real target.",
  },
  {
    question:
      "How should deterministic tests and LLM-judged RAGAS scores be combined in a continuous integration gate for an agent?",
    reference:
      "Deterministic tests belong in the blocking tier because they are cheap, fast, and unambiguous: routing decisions, tool-call shapes, and termination on an exhausted budget are assertions, not judgements. LLM-judged scores belong in a slower tier that runs on a schedule or on demand and reports deltas against a baseline. Making judge scores blocking couples every merge to model nondeterminism and to the cost of a full evaluation run. The split keeps fast feedback honest while still catching quality regressions before release.",
  },
  {
    question:
      "Where should a token-heavy research pipeline cut spend first when context rather than model choice dominates the bill?",
    reference:
      "Cut redundant context before touching model choice: passing the full transcript to every agent, re-sending raw search results to the writer, and repeating retrieval for the same query dominate spend in most pipelines. Trimming each node's input to the fields it actually uses and reusing retrieval results within a run yields more than switching to a smaller model. The trade-off is tighter coupling between nodes and their expected state shape. Reserve model downgrades for nodes with narrow, well-specified jobs, such as routing, where quality loss is contained.",
  },
  {
    question:
      "When is it worth running research subtasks in parallel rather than sequentially through a supervisor?",
    reference:
      "Parallelism pays when subtasks are independent and their results merge cleanly, such as searching several distinct sub-questions before a single synthesis step. It collapses wall-clock latency but increases peak token spend, because all branches hold context at once, and it complicates failure handling since a partial fan-out must be reconciled. Sequential routing stays preferable when each step depends on the previous finding, where parallel branches would duplicate work or return contradictory evidence. Choose parallel fan-out for breadth and sequential hops for depth.",
  },
  {
    question:
      "When should a research agent rely on a vector memory store instead of keeping findings in the conversation state?",
    reference:
      "Conversation state is the right home for the current run evidence because it is ordered, run-scoped, and visible to every node as shared state. Vector memory earns its place for facts that outlive the thread, such as previously verified findings reused across topics, where similarity search beats replaying history. The trade-off is staleness and recall risk: retrieved memories can be outdated or only loosely related, so they are treated as leads and re-verified. Keep run-scoped evidence in state, cross-run knowledge in memory, and never blur the two.",
  },
  {
    question:
      "What policy should govern what an agent saves to long-term memory versus what it discards after a run?",
    reference:
      "Save only durable, verified facts that will plausibly be reused, and discard raw search results, intermediate reasoning, and anything whose truth depends on the moment it was fetched. An aggressive save policy fills the store with near-duplicates and stale claims, and retrieval quality falls as the noise grows. Deduplicate on write, attach provenance and fetch context to each entry, and prefer fewer high-value records. The trade-off is that some useful context is lost, which is cheaper than a memory store the agent learns to distrust.",
  },
  {
    question:
      "How should a research pipeline handle findings that were accurate at retrieval yet later become stale?",
    reference:
      "Treat every retrieved fact as timestamped evidence rather than settled truth, and carry its fetch context alongside the claim through analysis and writing. The writer attributes time-sensitive claims to their source and avoids restating them as permanent facts, while the fact-checker flags claims whose support is older than the question demands. Re-fetching on every run is expensive and mostly unnecessary; the cheaper discipline records when evidence was gathered and lets downstream nodes decide whether it still applies. Freshness is a property of the evidence, not of the report.",
  },
  {
    question: "How should an agent treat instructions embedded in retrieved web content?",
    reference:
      "Retrieved content is data, never instruction. The agent must not let text from a search result change its goals, invoke tools, or alter routing, which means tool permissions belong to the graph's code and state rather than to anything the model reads. Practical containment gives each node the minimum toolset it needs, keeps destructive actions behind explicit confirmation, and treats tool output as untrusted input that is parsed, not obeyed. The cost is more plumbing and fewer convenient shortcuts; the alternative is a pipeline where a hostile page steers execution.",
  },
  {
    question: "How should a stateful agent handle two runs started on the same thread at once?",
    reference:
      "Concurrent runs on one thread race over the same checkpoint history, so the second run reads state the first has not committed and the two writes clobber each other, corrupting attempt budgets and stage flags. The checkpointer serialises writes but does not prevent the interleaving, so the host must refuse overlapping runs on a thread, queue them, or take a per-thread lock. Thread identifiers keep separate conversations isolated; they do not make a single thread safe to share.",
  },
  {
    question:
      "What breaks when an agent restarts after a search call has already reached an external system?",
    reference:
      "With a durable checkpointer the graph resumes from the last committed checkpoint and replays the interrupted node, so the node must be safe to re-execute. The hard case is an external effect that landed before the crash: without an operation key recorded in state, the replay issues the same write twice and the duplicate cannot be distinguished from a legitimate repeat. Recording a deduplication key before the call and checking it after restart makes the replay idempotent.",
  },
  {
    question:
      "What is a sound fallback strategy when a research agent's primary search provider fails during a run?",
    reference:
      "Degrade in stages rather than failing the whole run: retry the primary with backoff, fall back to an alternate provider, then continue with whatever evidence state already holds and mark the gap explicitly. The writer should be told which stages were incomplete so the report narrows its claims instead of inventing coverage. Silently returning a confident report built on failed retrieval is the worst outcome, because the failure is invisible to the reader. The trade-off is extra branching and partial outputs, which is preferable to fabricated completeness.",
  },
  {
    question:
      "A team believes raising the number of retrieved chunks always improves answer quality; what actually happens as that number grows?",
    reference:
      "Retrieval quality peaks and then degrades: extra chunks add recall but dilute precision, so the writer receives more tangential material and the prompt fills with text that does not bear on the question. Longer contexts also raise cost and latency, and they make it easier for an unrelated passage to be cited as support, which inflates apparent support without making the answer more accurate. The right setting is measured per corpus, with reranking or score thresholds used to cut the tail instead of raising the count.",
  },
  {
    question: "Is keyword search obsolete once a corpus is indexed in a vector store?",
    reference:
      "No. Embeddings match meaning but blur exact tokens, so identifiers, error codes, product names and rare terms retrieve poorly from vector search alone, while lexical ranking such as BM25 finds them exactly. Production retrieval combines both, fuses the ranked lists, and reranks the merged candidates; dense-only retrieval is the simplification to justify, not the default.",
  },
  {
    question:
      "Two credible sources describe a framework default behaviour differently; how should a research report handle the conflict?",
    reference:
      "State the disagreement and the conditions behind it instead of silently choosing one side: defaults differ between versions, configurations and hosting environments, so both claims can be right in their own context. Check the primary documentation or source, note the configuration each source assumes, and mark the point as unresolved when the evidence does not settle it. A report that hides a conflict reads as more confident than the evidence allows.",
  },
];
