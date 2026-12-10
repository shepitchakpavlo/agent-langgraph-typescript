import { Annotation, MessagesAnnotation } from "@langchain/langgraph";
import type { FactCheckReport } from "./schemas/factCheckReport";
import type { ResearchSummary } from "./schemas/researchSummary";

// Central source of truth for node names to avoid duplication
export const AGENTS = {
  RESEARCHER: "researchAgent",
  ANALYST: "analystAgent",
  WRITER: "writerAgent",
  FACT_CHECKER: "factCheckerAgent",
} as const;

export const NODES = {
  SUPERVISOR: "supervisor",
  ASSESSOR: "researchAssessor",
  FINISH: "finish",
  ...AGENTS,
  TOOLS: "tools",
} as const;

// What the supervisor may dispatch. There is no self-loop and no bare exit:
// FINISH is routed through the `finish` node, which asserts a report exists.
export const ROUTING_OPTIONS = [NODES.ASSESSOR, ...Object.values(AGENTS)] as const;
export type RoutingOption = (typeof ROUTING_OPTIONS)[number] | "FINISH";

/** How much pipeline this question earned:
 *  - direct: research already answers it → writer once, no analysis/verification
 *  - full: analysis → write → fact-check loop
 *  - undefined: not assessed yet */
export type WorkMode = "direct" | "full";

/** - pending: report written, not checked
 *  - verified: fact-checker confirmed every claim
 *  - failed: contradictions or gaps found (routing decides the fix)
 *  - unverified: attempt caps exhausted; shipping without a clean check
 *  - skipped: direct-answer path, verification intentionally not run */
export type VerificationStatus = "pending" | "verified" | "failed" | "unverified" | "skipped";

// Define the state using MessagesAnnotation.extend (modern LangGraph API)
// This ensures it is correctly recognized by LangGraph Studio's "Chat" mode.
export const AgentStateAnnotation = Annotation.Root({
  ...MessagesAnnotation.spec,
  // Full conversation history is already in messages (from MessagesAnnotation)

  // Array of raw facts/snippets gathered by the Researcher.
  researchData: Annotation<string[]>({
    default: () => [],
    reducer: (old, newVal) => old.concat(newVal),
  }),

  // Structured insights/outline created by the Analyst.
  synthesis: Annotation<ResearchSummary | undefined>(),

  // The polished Markdown output from the Writer. Always present at END.
  finalReport: Annotation<string | undefined>(),

  // Gate on the exit: set once, never cleared by later nodes.
  mode: Annotation<WorkMode | undefined>(),

  // Status flag from the Fact-Checker (or the direct-answer path).
  verificationStatus: Annotation<VerificationStatus>({
    default: () => "pending",
    reducer: (_, newVal) => newVal,
  }),

  // Detailed fact-checking report with claim-by-claim verification
  factCheckReport: Annotation<FactCheckReport | undefined>(),

  // Routing instruction for the Graph.
  nextAgent: Annotation<RoutingOption>({
    default: () => NODES.RESEARCHER,
    reducer: (_, newVal) => newVal,
  }),

  // Original userInput if needed as a helper
  userInput: Annotation<string>({
    default: () => "",
    reducer: (_, newVal) => newVal,
  }),

  // Attempt counters to prevent infinite loops. Both are incremented by the
  // supervisor on dispatch, so the cap is checked exactly before the next run.
  writerAttempts: Annotation<number>({
    default: () => 0,
    reducer: (_, newVal) => newVal,
  }),

  researcherAttempts: Annotation<number>({
    default: () => 0,
    reducer: (_, newVal) => newVal,
  }),

  // Maximum allowed attempts before forcing completion
  maxAttempts: Annotation<number>({
    default: () => 3,
    reducer: (_, newVal) => newVal,
  }),
});

// For easier typing in functions
export type AgentState = typeof AgentStateAnnotation.State;

/**
 * Read the delivered report. Callers must never substitute a placeholder for a
 * missing report — a graph that ends without one is a bug, not a bad answer.
 */
export function requireFinalReport(state: {
  finalReport?: string;
  verificationStatus?: VerificationStatus;
}): { report: string; verificationStatus: VerificationStatus } {
  const report = state.finalReport?.trim();
  if (!report) {
    throw new Error("Graph produced no finalReport (empty or undefined).");
  }
  return { report, verificationStatus: state.verificationStatus ?? "pending" };
}
