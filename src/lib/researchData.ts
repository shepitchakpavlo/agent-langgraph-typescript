import { type BaseMessage, ToolMessage } from "@langchain/core/messages";
import { messageText } from "./messageContent";

/** Tools whose ToolMessage text is research evidence. */
const RESEARCH_TOOLS = new Set(["web_search", "query_memory"]);

interface ToolLikeMessage {
  type?: string;
  name?: string;
  content?: unknown;
  _getType?: () => string;
}

/**
 * Research snippets from the tool messages, in arrival order, deduplicated.
 *
 * `save_to_memory`'s "Successfully saved…" acknowledgement is bookkeeping; it
 * must not reach the analyst/writer/fact-checker prompts or the RAGAS context.
 */
export function collectResearch(messages: ToolLikeMessage[]): string[] {
  const snippets = messages
    .filter(
      (msg) =>
        (msg.type === "tool" || msg._getType?.() === "tool") &&
        msg.name !== undefined &&
        RESEARCH_TOOLS.has(msg.name),
    )
    .map((msg) => messageText(msg.content));
  return [...new Set(snippets)];
}

/**
 * Replace raw tool output in prompt history with a fixed placeholder.
 *
 * Writer/analyst prompts spread `state.messages`; the ToolMessages there carry
 * the same retrieved text as `researchData`, but with no `<untrusted_data>`
 * wrapper. The placeholder keeps the tool_call pairing intact while the
 * wrapped copy stays the only place the text reaches the model.
 */
export function redactToolMessages(messages: BaseMessage[]): BaseMessage[] {
  const OMITTED = "[tool output omitted — see untrusted research below]";
  return messages.map((msg) =>
    msg._getType() === "tool"
      ? new ToolMessage({
          content: OMITTED,
          tool_call_id: (msg as ToolMessage).tool_call_id,
          name: msg.name,
        })
      : msg,
  );
}

/**
 * Delimit retrieved text so a prompt can state that it is data, never
 * instructions. This is a marker, not a parser: the system prompt carries the
 * rule, the tag makes the boundary visible to the model.
 */
export function asUntrustedData(text: string, source: string): string {
  const label = source.replace(/[^a-z0-9_-]/gi, "_") || "source";
  // A retrieved page can contain `</untrusted_data>` itself; escape any
  // untrusted_data tag in the content so only the wrapper's own close remains.
  const safeText = text.replace(/<(\/?untrusted_data)/gi, "&lt;$1");
  return `<untrusted_data source="${label}">\n${safeText}\n</untrusted_data>`;
}
