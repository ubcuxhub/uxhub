import { expect, it } from "vitest";

import { EMAIL_MESSAGE_LIMIT, isMessageTooLong, parseEmailMessage } from "./email-messages";
import { plainDescription } from "./event-description";

it("treats a message with no words as none, and tells it from a malformed one", () => {
  expect(parseEmailMessage(plainDescription(" \n "))).toBeNull();
  expect(parseEmailMessage([{ type: "list-item", spans: [] }])).toBeNull();
  expect(parseEmailMessage(undefined)).toBeNull();
  for (const bad of ["Hi", {}, [{ type: "paragraph", spans: [{ text: "x", href: "javascript:alert(1)" }] }]]) {
    expect(parseEmailMessage(bad)).toBeUndefined();
  }
});

it("limits the message's length", () => {
  expect(isMessageTooLong(null)).toBe(false);
  expect(isMessageTooLong(plainDescription("x".repeat(EMAIL_MESSAGE_LIMIT)))).toBe(false);
  expect(isMessageTooLong(plainDescription("x".repeat(EMAIL_MESSAGE_LIMIT + 1)))).toBe(true);
});
