import fs from "node:fs";
import path from "node:path";
import { END, START, StateGraph } from "@langchain/langgraph";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { demoTools, isDemo } from "./lib/demo";
import {
  analystAgent,
  factCheckerAgent,
  finishAgent,
  researchAgent,
  researchAssessor,
  supervisor,
  writerAgent,
} from "./nodes";
import { AgentStateAnnotation, NODES } from "./state";
import { queryMemoryTool } from "./tools/queryMemory";
import { evaluateRAGTool } from "./tools/ragasEvaluation";
import { saveMemoryTool } from "./tools/saveMemory";
import { webSearch } from "./tools/webSearch";

// Initialize the tool node with our search, memory, and evaluation tools.
// DEMO_MODE=1 swaps in canned results so `yarn demo` needs no keys.
const toolNode = new ToolNode(
  isDemo() ? demoTools : [webSearch, queryMemoryTool, saveMemoryTool, evaluateRAGTool],
);

// Retry policy for LLM nodes (handles rate limits, transient errors)
const llmRetryPolicy = {
  maxAttempts: 3,
  initialDelay: 1000,
  maxDelay: 10000,
  backoffMultiplier: 2,
  retryOn: (e: unknown): boolean => {
    // Retry on 5xx errors, rate limits (429), or transient 400s
    const error = e as { status?: number; statusCode?: number } | null;
    const status = error?.status || error?.statusCode;
    if (status === 429) return true; // Rate limit
    if (status && status >= 500) return true; // Server error
    // Don't retry on 400 (bad request) - those need fixes
    return false;
  },
};

// Define the workflow using the state annotation
export const workflow = new StateGraph(AgentStateAnnotation)
  // 1. ADD ALL NODES FIRST (Crucial for TypeScript inference)
  .addNode(NODES.SUPERVISOR, supervisor, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.RESEARCHER, researchAgent, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.TOOLS, toolNode)
  .addNode(NODES.ANALYST, analystAgent, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.FACT_CHECKER, factCheckerAgent, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.WRITER, writerAgent, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.ASSESSOR, researchAssessor, { retryPolicy: llmRetryPolicy })
  .addNode(NODES.FINISH, finishAgent)

  // 2. DEFINE EDGES
  .addEdge(START, NODES.SUPERVISOR)

  // Supervisor decides what to do next
  .addConditionalEdges(NODES.SUPERVISOR, (state) => state.nextAgent, {
    [NODES.RESEARCHER]: NODES.RESEARCHER,
    [NODES.ANALYST]: NODES.ANALYST,
    [NODES.FACT_CHECKER]: NODES.FACT_CHECKER,
    [NODES.WRITER]: NODES.WRITER,
    [NODES.ASSESSOR]: NODES.ASSESSOR,
    // FINISH is not a bare exit: it goes through the node that asserts a report.
    FINISH: NODES.FINISH,
  })

  // Researcher tool loop
  .addConditionalEdges(NODES.RESEARCHER, toolsCondition, {
    [NODES.TOOLS]: NODES.TOOLS,
    [END]: NODES.SUPERVISOR, // Returns to supervisor if no tools are called
  })
  .addEdge(NODES.TOOLS, NODES.RESEARCHER)

  // Linear flow back to supervisor
  .addEdge(NODES.FACT_CHECKER, NODES.SUPERVISOR)
  .addEdge(NODES.ANALYST, NODES.SUPERVISOR)
  .addEdge(NODES.WRITER, NODES.SUPERVISOR)
  .addEdge(NODES.ASSESSOR, NODES.SUPERVISOR)
  .addEdge(NODES.FINISH, END);

// Compile the graph.
// Persistence: SQLite on disk so threads survive restarts. `langgraph dev`/Platform
// inject their own checkpointer, so opt out there with CHECKPOINTER=memory.
function buildCheckpointer() {
  if (process.env.CHECKPOINTER === "memory") return undefined;
  const dbPath =
    process.env.CHECKPOINT_DB_PATH ?? path.join(process.cwd(), "data", "checkpoints.sqlite");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return SqliteSaver.fromConnString(dbPath);
}

export const app = workflow.compile({
  checkpointer: buildCheckpointer(),
});
