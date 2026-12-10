import { log } from "../lib/log";
import { type AgentState, requireFinalReport } from "../state";

/**
 * Finish: the single terminal node before END.
 *
 * Every FINISH routes here, so "the graph ended without a report" is impossible
 * to reach silently — it throws where the contract is broken instead of letting
 * a caller print a placeholder like "No answer generated".
 */
export async function finishAgent(state: AgentState): Promise<Partial<AgentState>> {
  const { report, verificationStatus } = requireFinalReport(state);
  log("FINISH", `report ${report.length} chars, verification=${verificationStatus}`);
  return {};
}
