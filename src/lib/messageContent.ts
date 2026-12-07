/**
 * Text of an `AIMessage`/`ToolMessage` content.
 *
 * Chat/completions hands back a string, but the Responses API (and some
 * gateways) hand back an array of content blocks — reasoning, tool calls and
 * `{type: "text", text}` parts. `String(content)` turns that into
 * "[object Object]", so every consumer goes through here.
 */
export function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (Array.isArray(content)) return content.map(messageText).join("");
  if (typeof content === "object") {
    const text = (content as { text?: unknown }).text;
    if (typeof text === "string") return text;
  }
  return "";
}
