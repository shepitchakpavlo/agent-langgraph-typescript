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
 * Delimit retrieved text so a prompt can state that it is data, never
 * instructions. This is a marker, not a parser: the system prompt carries the
 * rule, the tag makes the boundary visible to the model.
 */
export function asUntrustedData(text: string, source: string): string {
  const label = source.replace(/[^a-z0-9_-]/gi, "_") || "source";
  return `<untrusted_data source="${label}">\n${text}\n</untrusted_data>`;
}
