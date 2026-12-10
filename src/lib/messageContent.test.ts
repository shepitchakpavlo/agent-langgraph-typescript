import { describe, expect, it } from "vitest";
import { messageText } from "./messageContent";

describe("messageText", () => {
  it("returns a plain string unchanged", () => {
    expect(messageText("hello")).toBe("hello");
  });

  it("joins text blocks from the Responses API", () => {
    expect(
      messageText([
        { type: "text", text: "Hello " },
        { type: "text", text: "world" },
      ]),
    ).toBe("Hello world");
  });

  it("accepts blocks without a type field and skips non-text blocks", () => {
    expect(
      messageText([{ text: "a" }, { type: "reasoning", summary: [] }, { type: "text", text: "b" }]),
    ).toBe("ab");
  });

  it("reads a single content block object", () => {
    expect(messageText({ type: "text", text: "solo" })).toBe("solo");
  });

  it("returns an empty string for null, undefined and textless objects", () => {
    expect(messageText(null)).toBe("");
    expect(messageText(undefined)).toBe("");
    expect(messageText({ type: "image_url", image_url: { url: "x" } })).toBe("");
  });

  it("never produces '[object Object]'", () => {
    expect(messageText([{ type: "text", text: "ok" }])).not.toContain("[object Object]");
  });
});
