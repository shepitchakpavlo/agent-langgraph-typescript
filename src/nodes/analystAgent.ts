import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { invokeStructured } from "../lib/structuredOutput";
import { truncate } from "../lib/truncate";
import { getLlm } from "../llm";
import { ResearchSummarySchema } from "../schemas/researchSummary";
import type { AgentState } from "../state";

// Summarization Agent: Synthesizes all research results into a structured summary
export async function analystAgent(state: AgentState): Promise<Partial<AgentState>> {
  // Same bound as the writer: researchData is unbounded across rounds.
  const researchContext = truncate(
    state.researchData.join("\n\n---\n\n"),
    12000,
    "analyst research",
  );

  const response = await invokeStructured(
    getLlm("analystAgent"),
    [
      new SystemMessage(
        "You are a research summarizer. Based on the search results gathered, create a comprehensive, well-organized summary. " +
          "Synthesize all key findings into the structured format provided.",
      ),
      ...state.messages,
      new HumanMessage(`Synthesize the following research data:\n\n${researchContext}`),
    ],
    ResearchSummarySchema,
    { name: "researchSummary", label: "analystAgent" },
  );

  return {
    synthesis: response,
    messages: [
      new AIMessage(
        "Analysis complete. I have synthesized the research data into a structured summary.",
      ),
    ],
  };
}
