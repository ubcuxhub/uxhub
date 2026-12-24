import { describe, expect, it } from "vitest";

import { DECISION_MESSAGE_LIMIT, EMPTY_DECISION_MESSAGES, isMessageTooLong, parseDecisionMessage, parseDecisionMessages } from "./decision-messages";
import { plainDescription } from "./event-description";

describe("parseDecisionMessages", () => {
  it("fills in decisions without a message, as the column's default has none", () => {
    expect(parseDecisionMessages({})).toEqual(EMPTY_DECISION_MESSAGES);
    expect(parseDecisionMessages({ accepted: plainDescription("Hi"), other: "x" })).toEqual({
      ...EMPTY_DECISION_MESSAGES,
      accepted: plainDescription("Hi"),
    });
  });

  it("refuses anything malformed, including an unsafe link", () => {
    for (const value of [null, [], "x", { accepted: "Hi" }, { rejected: [{ type: "paragraph", spans: [{ text: "x", href: "javascript:alert(1)" }] }] }]) {
      expect(parseDecisionMessages(value)).toBeNull();
    }
  });
});

it("treats a message with no words as none, and tells it from a malformed one", () => {
  expect(parseDecisionMessage(plainDescription(" \n "))).toBeNull();
  expect(parseDecisionMessage([{ type: "list-item", spans: [] }])).toBeNull();
  expect(parseDecisionMessage(undefined)).toBeNull();
  expect(parseDecisionMessage("Hi")).toBeUndefined();
});

it("limits the message's length", () => {
  expect(isMessageTooLong(null)).toBe(false);
  expect(isMessageTooLong(plainDescription("x".repeat(DECISION_MESSAGE_LIMIT)))).toBe(false);
  expect(isMessageTooLong(plainDescription("x".repeat(DECISION_MESSAGE_LIMIT + 1)))).toBe(true);
});
