import { describe, expect, it } from "vitest";
import { defaultFormState } from "../components/event-form/event-form-schema";
import { parseWorkingDocument } from "./event-working-document";
const document = { version: 1, formState: defaultFormState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
describe("working document boundary", () => {
  it("accepts an empty incomplete draft without public event defaults", () => expect(parseWorkingDocument(document).formState.name).toBe(""));
  it("configures older drafts from their price and round-trips incomplete new settings", () => {
    const oldState = Object.fromEntries(Object.entries(defaultFormState).filter(([key]) => !["pricing_mode", "pricing_amount", "marketing_mode", "marketing_url", "page_slug", "slug_edited", "is_featured"].includes(key)));
    for (const [regular_price, pricing_mode] of [["12", "paid"], ["0", "free"], ["", "paid"]]) {
      expect(parseWorkingDocument({ ...document, formState: { ...oldState, regular_price } }).formState).toMatchObject({ pricing_mode, pricing_amount: regular_price, configuration_initialized: false });
      expect(parseWorkingDocument({ ...document, formState: { ...oldState, pricing_mode: "legacy", regular_price } }).formState).toMatchObject({ pricing_mode, pricing_amount: regular_price, configuration_initialized: true });
    }
    const incomplete = { ...document, formState: { ...defaultFormState, marketing_mode: "external", marketing_url: "https://", pricing_mode: "paid", pricing_amount: "" } };
    expect(parseWorkingDocument(incomplete)).toEqual(incomplete);
  });
  it("preserves incomplete section values and unfinished cards", () => {
    const incomplete = { ...document, checkInEvents: [{ name: "Doors", start_time: "", end_time: "" }], sponsors: [{ name: "Unfinished", brand_logo_path: "", isEditing: true }] };
    expect(parseWorkingDocument(JSON.parse(JSON.stringify(incomplete)))).toEqual(incomplete);
  });
  it.each([{ ...document, formState: { ...defaultFormState, agenda_enabled: "false" } }, { ...document, checkInEvents: [{}] }, { ...document, formState: { ...defaultFormState, name: 5 } }, { ...document, formState: { ...defaultFormState, image_url: "data:local-file" } }, { ...document, formState: { ...defaultFormState, short_description: "x".repeat(121) } }])("rejects malformed fields or unsaved file previews", value => expect(() => parseWorkingDocument(value)).toThrow());
});

it("keeps saved session and question IDs without retired file-control fields", () => {
  const current = {
    ...document,
    checkInEvents: [{ id: "session-1", name: "Doors", start_time: "", end_time: "" }],
    applicationTemplate: [{ id: "question-1", question: "Resume", description: "", response: "file_upload", is_required: false, max_char_limit: "", response_options: [] }],
  };
  expect(parseWorkingDocument(JSON.parse(JSON.stringify(current)))).toEqual(current);
  expect(() => parseWorkingDocument({ ...current, checkInEvents: [{ ...current.checkInEvents[0], id: 1 }] })).toThrow();
  expect(() => parseWorkingDocument({ ...current, applicationTemplate: [{ ...current.applicationTemplate[0], id: 1 }] })).toThrow();
});

it("drops the email settings that moved to the Emails tab, whatever an older document holds", () => {
  const older = { ...document, formState: { ...defaultFormState, reminder_schedule: "both", decision_messages: { accepted: "not a message" } } };
  expect(parseWorkingDocument(older)).toEqual(document);
});

it("keeps member prices exactly as typed, defaults them for older documents, and refuses anything but text", () => {
  const document = { version: 1, formState: { ...defaultFormState, pricing_mode: "paid", tier_prices: { a: "7.", b: "" } }, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
  expect(parseWorkingDocument(document).formState.tier_prices).toEqual({ a: "7.", b: "" });
  const older = Object.fromEntries(Object.entries(document.formState).filter(([key]) => key !== "tier_prices"));
  expect(parseWorkingDocument({ ...document, formState: older }).formState.tier_prices).toEqual({});
  for (const tier_prices of [{ a: 7 }, ["7"], null]) {
    expect(() => parseWorkingDocument({ ...document, formState: { ...document.formState, tier_prices } })).toThrow("Invalid draft prices.");
  }
});
