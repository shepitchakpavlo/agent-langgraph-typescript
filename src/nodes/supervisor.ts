import { log } from "../lib/log";
import { type AgentState, NODES } from "../state";

/**
 * Supervisor: a deterministic state → next-node table.
 *
 * No LLM here. An LLM router working from prose rules invents rules the prompt
 * never gave (it exited the graph before a report existed) and decides the same
 * state differently across runs. Ambiguity is confined to `researchAssessor`.
 *
 * Attempt counters are incremented on dispatch — the exact place the cap is
 * checked — so the node↔tools research loop cannot overshoot them.
 */
export function supervisor(state: AgentState): Partial<AgentState> {
  const contradictions = (state.factCheckReport?.failedClaims ?? []).filter(
    (claim) => claim.status === "failed",
  ).length;

  /** Cap exhausted: ship what we have, but never claim it is clean. */
  const forcedFinish = (): Partial<AgentState> => {
    log(
      "SUPERVISOR",
      `Attempt caps hit (writer ${state.writerAttempts}/${state.maxAttempts}, ` +
        `researcher ${state.researcherAttempts}/${state.maxAttempts}). Finishing unverified.`,
    );
    return { nextAgent: "FINISH", verificationStatus: "unverified" };
  };

  // 1. A report exists — decide whether it can ship.
  if (state.finalReport) {
    if (
      state.mode === "direct" ||
      state.verificationStatus === "verified" ||
      state.verificationStatus === "skipped" ||
      state.verificationStatus === "unverified"
    ) {
      return { nextAgent: "FINISH" };
    }
    if (state.verificationStatus === "pending") {
      return { nextAgent: NODES.FACT_CHECKER };
    }

    // verificationStatus === "failed"
    if (contradictions > 0) {
      // Writer contradicted the research → make it fix the claims.
      if (state.writerAttempts >= state.maxAttempts) return forcedFinish();
      return { nextAgent: NODES.WRITER, writerAttempts: state.writerAttempts + 1 };
    }
    // Only unverifiable claims → data is missing, gather more. Drop the report
    // so the write that follows the new research cannot pass for the checked
    // one: the writer must rewrite it from the larger researchData, and the
    // fact-checker must run on that rewrite.
    if (state.researcherAttempts >= state.maxAttempts) return forcedFinish();
    return {
      nextAgent: NODES.RESEARCHER,
      researcherAttempts: state.researcherAttempts + 1,
      finalReport: "",
    };
  }

  // 2. No report, no research.
  if (state.researchData.length === 0) {
    if (state.researcherAttempts >= state.maxAttempts) {
      if (state.writerAttempts >= state.maxAttempts) return forcedFinish();
      return { nextAgent: NODES.WRITER, writerAttempts: state.writerAttempts + 1 };
    }
    return { nextAgent: NODES.RESEARCHER, researcherAttempts: state.researcherAttempts + 1 };
  }

  // 3. Research in hand, pipeline shape undecided → ask the one honest LLM
  //    question: does this research already answer the question as-is?
  if (!state.mode) {
    return { nextAgent: NODES.ASSESSOR };
  }

  // 4. Full pipeline: analyse once, then write.
  if (state.mode === "full" && !state.synthesis) {
    return { nextAgent: NODES.ANALYST };
  }
  if (state.writerAttempts >= state.maxAttempts) return forcedFinish();
  return { nextAgent: NODES.WRITER, writerAttempts: state.writerAttempts + 1 };
}
