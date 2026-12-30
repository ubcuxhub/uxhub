// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type FormEvent } from "react";
import { ApplicationTiming } from "../components/event-form/ApplicationTiming";
import { defaultFormState, checkInDraftsFromRows, formStateFromEvent, getInitialFormState, questionsFromRows } from "../components/event-form/event-form-schema";
import type { EventApplicationQuestionRow, EventRow } from "@/lib/supabase/models";
import { useEventForm } from "./use-event-form";
import { parseWorkingDocument } from "../lib/event-working-document";
import { toast } from "@/components/ui/toast";
import { emptyLocation } from "../lib/event-date-location";
import { plainDescription } from "@/lib/event-description";
vi.mock("@/components/ui/toast", () => ({ toast: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() } }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./use-unsaved-changes-guard", () => ({ useUnsavedChangesGuard: vi.fn() }));
vi.mock("@/features/admin/actions", () => ({
  recoverAdminEventDraftAction: vi.fn(async () => null), recoverAdminEventMutationAction: vi.fn(async () => null), savePastEventResourcesAction: vi.fn(), loadAdminEventDeletionInfoAction: vi.fn(async () => null), saveAdminEventDraftAction: vi.fn(async () => ({ id: "draft-1", revision: 1 })),
  saveAdminEventAction: vi.fn(async () => ({
    id: "event-1",
    checkInSessionIds: [],
    questionIds: [],
  })),
  checkEventPriceChangeAction: vi.fn(async () => null),
  deleteAdminEventAction: vi.fn(),
  discardUnusedEventImageAction: vi.fn(),
}));
import { checkEventPriceChangeAction, saveAdminEventAction, saveAdminEventDraftAction } from "@/features/admin/actions";

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.mocked(saveAdminEventAction).mockResolvedValue({ id: "event-1", checkInSessionIds: [], questionIds: [] });
  vi.mocked(saveAdminEventDraftAction).mockResolvedValue({ id: "draft-1", revision: 1 });
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2024-01-01T00:00:00Z"));
});

it("retries a failed draft save with the latest edited values and preserves leave-dialog mode", async () => {
  const { result } = renderHook(() => useEventForm({ eventId: draftEvent.id, initialEvent: draftEvent }));
  act(() => result.current.handleFieldChange("name", "First title"));
  vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Offline" });
  await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(false); });
  expect(result.current.hasUnsavedChanges).toBe(true);
  expect(result.current.showDraftSaved).toBe(false);
  const [title, options] = vi.mocked(toast.error).mock.calls.at(-1)!;
  expect(title).toBe("Couldn’t save your draft");
  expect(options!.duration).toBe(Infinity);
  expect(options!.action?.label).toBe("Try again");
  act(() => result.current.handleFieldChange("name", "Edited after failure"));
  await act(async () => { options!.action!.onClick(); });
  expect(vi.mocked(saveAdminEventAction).mock.calls.at(-1)![0].event).toMatchObject({ name: "Edited after failure", status: "draft", publish_at: null });
  expect(result.current.hasUnsavedChanges).toBe(false);
  expect(result.current.showDraftSaved).toBe(false);
  expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
  expect(toast.dismiss).toHaveBeenCalledWith(options!.id);
});

it("keeps a rejected duplicate URL editable and displays the server's readable refusal", async () => {
  const { result } = renderHook(() => useEventForm({ eventId: draftEvent.id, initialEvent: draftEvent }));
  act(() => result.current.handleFieldChange("page_slug", "taken-url"));
  vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "This page URL is already in use." });
  await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(false); });
  expect(result.current.formState.page_slug).toBe("taken-url");
  expect(result.current.hasUnsavedChanges).toBe(true);
  expect(result.current.error).toBeNull();
  expect(result.current.serverIssues).toEqual([{ section: "basics", target: "event-page-slug", message: "This page URL is already in use.", required: false }]);
  expect(result.current.validationAttempt).toBe(1);
  expect(toast.error).not.toHaveBeenCalled();
  act(() => result.current.handleFieldChange("page_slug", "available-url"));
  expect(result.current.serverIssues).toEqual([]);
  await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
  expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ configured_slug: "available-url" }) }));
});

it("attaches publication URL conflicts to the field without a save-error toast", async () => {
  const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event }));
  act(() => result.current.handleFieldChange("page_slug", "taken-url"));
  vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "This page URL is already in use." });
  await act(async () => { expect(await result.current.handlePublication("publish")).toBe(false); });
  expect(saveAdminEventAction).toHaveBeenCalled();
  expect(result.current.error).toBeNull();
  expect(result.current.serverIssues).toEqual([expect.objectContaining({ target: "event-page-slug", message: "This page URL is already in use." })]);
  expect(toast.error).not.toHaveBeenCalled();
  act(() => result.current.handleFieldChange("page_slug", "available-url"));
  expect(result.current.serverIssues).toEqual([]);
  await act(async () => { expect(await result.current.handlePublication("publish")).toBe(true); });
});

describe("legacy browser draft recovery", () => {
  const key = "event_create_form_draft";
  it("restores incomplete work as dirty and keeps the browser copy until a durable save succeeds", async () => {
    const legacy = { formState: { name: "Recovered draft", description: "Old overview", regular_price: "12.50", member_price: "5" }, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
    localStorage.setItem(key, JSON.stringify(legacy));
    const { result } = renderHook(() => useEventForm({}));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.formState.name).toBe("Recovered draft");
    expect(result.current.formState.description).toBe("Old overview");
    expect(result.current.formState).toMatchObject({ pricing_mode: "legacy", regular_price: "12.50", member_price: "5", page_slug: "recovered-draft" });
    expect(result.current.hasUnsavedChanges).toBe(true);
    // Incomplete recovered work cannot be saved; the browser copy stays.
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(false); });
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(saveAdminEventAction).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(JSON.stringify(legacy));
  });

  it("clears the browser copy only once a complete recovered draft is saved", async () => {
    const legacy = { formState: { ...completeState, name: "Recovered draft" }, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
    localStorage.setItem(key, JSON.stringify(legacy));
    const { result } = renderHook(() => useEventForm({}));
    await act(async () => { await Promise.resolve(); });
    vi.mocked(saveAdminEventDraftAction).mockRejectedValueOnce(new Error("Offline"));
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(false); });
    expect(localStorage.getItem(key)).toBe(JSON.stringify(legacy));
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(true); });
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ draftId: vi.mocked(saveAdminEventDraftAction).mock.calls.at(-1)![0].id, event: expect.objectContaining({ name: "Recovered draft", status: "draft" }) }));
    expect(localStorage.getItem(key)).toBeNull();
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it("keeps invalid recovery data and asks for images whose object URLs expired", async () => {
    localStorage.setItem(key, JSON.stringify({ formState: { name: "With image", image_url: "blob:expired" } }));
    const { result, unmount } = renderHook(() => useEventForm({}));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.formState.name).toBe("With image");
    expect(result.current.formState.image_url).toBe("");
    expect(result.current.error).toMatch(/Select its images again/);
    unmount();
    localStorage.setItem(key, "invalid JSON");
    const invalid = renderHook(() => useEventForm({}));
    await act(async () => { await Promise.resolve(); });
    expect(invalid.result.current.error).toMatch(/could not be restored/);
    expect(localStorage.getItem(key)).toBe("invalid JSON");
  });

  it("does not replace an existing event with a browser draft", async () => {
    localStorage.setItem(key, JSON.stringify({ formState: { name: "Old local draft" } }));
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event }));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.formState.name).toBe(event.name);
    expect(localStorage.getItem(key)).not.toBeNull();
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const event = {
  id: "event-1",
  name: "Scheduled event",
  slug: "scheduled-event",
  is_featured: false,
  short_description: "Preview",
  description: "Description",
  status: "draft",
  event_type: "regular",
  regular_price: 0,
  member_price: 0,
  max_capacity: 10,
  location_type: "in_person", location_building: "Nest", location_address: "6133 University Blvd",
  starts_at: "2024-07-01T17:00:00+00:00",
  ends_at: "2024-07-01T18:00:00+00:00",
  registration_opens_at: "2024-06-01T16:00:00+00:00",
  registration_closes_at: null,
  publish_at: "2024-07-01T17:00:00Z",
  mentors_enabled: false,
  sponsors_enabled: false,
  requires_application: false,
} as EventRow;
const draftEvent = { ...event, publish_at: null } as EventRow;
const completeState = {
  ...defaultFormState, name: "Design Sprint", short_description: "A day of design", description: "Overview",
  description_rich: plainDescription("Overview"), pricing_mode: "legacy" as const, max_capacity: "10",
  date_location: { automatic: true, audience: "everyone" as const, location: { ...emptyLocation(), building: "Nest", address: "6133 University Blvd" }, dates: [{ key: "one", session_id: null, date: "2099-08-01", start: "09:00", end: "17:00", label: "Opening", location: null }] },
  starts_at: "2099-08-01T09:00", ends_at: "2099-08-01T17:00",
};
/** Completes a new event through the form, leaving its URL automatic. */
const fillComplete = (form: ReturnType<typeof useEventForm>) => {
  for (const [field, value] of Object.entries(completeState)) {
    if (field !== "page_slug" && field !== "slug_edited") form.handleFieldChange(field as keyof typeof completeState, value as never);
  }
};

// These dates use historical Pacific offsets so timezone rule updates cannot
// change the expected values for a future year.
describe("event form publishing schedule", () => {
  it("cancels scheduling when changing to active", () => {
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event }));
    act(() => result.current.handleFieldChange("status", "active"));
    expect(result.current.formState.status).toBe("active");
    expect(result.current.formState.publish_at).toBe("");
  });

  it.each([
    [undefined, "2024-07-01T17:00:00.000Z"],
    ["2024-12-01T10:00", "2024-12-01T18:00:00.000Z"],
    ["", null],
  ])("loads the schedule and saves the edited value %s", async (value, expected) => {
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: event,
      initialCheckInSessions: [{
        id: "check-in-1",
        agenda_item_id: null, created_at: null,
        updated_at: null,
        event_id: event.id,
        name: "Doors",
        start_time: "2024-07-01T17:00:00Z",
        end_time: "2024-07-01T18:00:00Z",
      }],
    }));
    expect(result.current.formState.publish_at).toBe("2024-07-01T10:00");
    if (value !== undefined) {
      act(() => result.current.handleFieldChange("publish_at", value));
    }
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
    });
    expect(result.current.error).toBeNull();
    expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({ publish_at: expected }),
    }));
  });

  it("edits the schedule as Pacific wall-clock time and saves only the new columns", async () => {
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: event,
      initialCheckInSessions: [{
        id: "check-in-1",
        agenda_item_id: null, created_at: null,
        updated_at: null,
        event_id: event.id,
        name: "Doors",
        start_time: "2024-07-01T17:00:00Z",
        end_time: "2024-07-01T18:00:00Z",
      }],
    }));
    expect(result.current.formState).toMatchObject({
      starts_at: "2024-07-01T10:00",
      ends_at: "2024-07-01T11:00",
      registration_opens_at: "2024-06-01T09:00",
      registration_closes_at: "",
    });
    act(() => {
      const dates = result.current.formState.date_location!;
      result.current.handleFieldChange("date_location", { ...dates, dates: [{ ...dates.dates[0], items: dates.dates[0].items!.map(item => ({ ...item, end: "12:30" })) }] });
      result.current.handleFieldChange("registration_closes_at", "2024-06-30T23:59");
      result.current.handleFieldChange("publish_at", "2024-06-29T10:00");
      result.current.handleFieldChange("requires_application", true);
      result.current.addApplicationQuestion("short_text");
      result.current.updateApplicationQuestion(0, "question", "Why attend?");
    });
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
    });
    expect(result.current.error).toBeNull();
    const payload = vi.mocked(saveAdminEventAction).mock.calls[0][0].event;
    expect(payload).toMatchObject({
      starts_at: "2024-07-01T17:00:00.000Z",
      ends_at: "2024-07-01T19:30:00.000Z",
      registration_opens_at: "2024-06-01T16:00:00.000Z",
      registration_closes_at: "2024-07-01T06:59:00.000Z",
      requires_application: true,
    });
    // save_admin_event_atomically writes every events column the payload
    // names, so this is exactly what a save can change.
    expect(Object.keys(payload).sort()).toEqual([
      "agenda_enabled",
      "configured_marketing_mode", "configured_marketing_url", "configured_slug", "configured_slug_edited", "created_at", "description", "description_rich", "ends_at", "event_colour", "event_type", "header_colour", "header_image_url", "image_url", "is_featured",
      "location_address_url", "location_building", "location_room",
      "max_capacity", "max_team_size", "mentors_enabled", "min_team_size", "name", "publish_at",
      "registration_closes_at", "registration_opens_at",
      "requires_application", "short_description", "sponsors_enabled",
      "starts_at", "status", "team_deadline", "teams_enabled",
    ]);
  });
});


describe("saving drafts applies edits", () => {
  it("refuses an incomplete draft, reveals what is missing and sends nothing", async () => {
    const { result } = renderHook(() => useEventForm({}));
    act(() => result.current.handleFieldChange("name", "Work in progress"));
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(false); });
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(saveAdminEventAction).not.toHaveBeenCalled();
    expect(result.current.publishAttempted).toBe(true);
    expect(result.current.validationAttempt).toBe(1);
    expect(result.current.error).not.toBeNull();
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.showDraftSaved).toBe(false);
  });
  it("applies an existing draft's edits to the event, keeps it a draft and announces it", async () => {
    const { result } = renderHook(() => useEventForm({ eventId: draftEvent.id, initialEvent: draftEvent }));
    act(() => result.current.handleFieldChange("name", "Renamed draft"));
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(true); });
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({ eventId: draftEvent.id, draftId: undefined, event: expect.objectContaining({ name: "Renamed draft", status: "draft", publish_at: null }) }));
    expect(result.current.publication).toEqual({ status: "draft", publish_at: null });
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.successMessage).toBe("Draft saved");
    expect(result.current.showDraftSaved).toBe(true);
    expect(result.current.publicationSuccess).toBeNull();
  });
  it("gives a new event its identity and applies the same edits in one save", async () => {
    const { result } = renderHook(() => useEventForm({}));
    act(() => fillComplete(result.current));
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(true); });
    expect(saveAdminEventDraftAction).toHaveBeenCalledTimes(1);
    expect(saveAdminEventDraftAction).toHaveBeenCalledWith(expect.objectContaining({ eventId: null }));
    const { id } = vi.mocked(saveAdminEventDraftAction).mock.calls[0][0];
    expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({ draftId: id, eventId: id, event: expect.objectContaining({ name: "Design Sprint", status: "draft" }) }));
    expect(result.current.eventId).toBe("event-1");
    expect(result.current.hasUnsavedChanges).toBe(false);
    expect(result.current.showDraftSaved).toBe(true);
  });
  it("keeps a new event's edits unsaved when the apply after its identity step fails, then retries the apply", async () => {
    const { result } = renderHook(() => useEventForm({}));
    act(() => fillComplete(result.current));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Offline" });
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(false); });
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.successMessage).toBeNull();
    expect(result.current.showDraftSaved).toBe(false);
    await act(async () => { expect(await result.current.handleSaveDraft()).toBe(true); });
    const { id } = vi.mocked(saveAdminEventDraftAction).mock.calls[0][0];
    expect(saveAdminEventDraftAction).toHaveBeenCalledTimes(1);
    // The retry targets the permanent event the identity step returned.
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ draftId: id, eventId: "draft-1" }));
    expect(result.current.hasUnsavedChanges).toBe(false);
  });
  it("keeps entered work and its dirty state after a failed save", async () => {
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Draft changed elsewhere" });
    const { result } = renderHook(() => useEventForm({ eventId: draftEvent.id, initialEvent: draftEvent }));
    act(() => result.current.handleFieldChange("name", "Keep me"));
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(false); });
    expect(result.current.formState.name).toBe("Keep me");
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.error).toBe("Draft changed elsewhere");
    expect(result.current.showDraftSaved).toBe(false);
  });
});


it("reopens a saved unfinished card as clean while retaining all its values", () => {
  const draft = { id: "saved-draft", revision: 2, document: { version: 1 as const, formState: { ...getInitialFormState(), name: "Saved" }, checkInEvents: [], mentors: [], sponsors: [{ name: "Still editing", brand_logo_path: "", isEditing: true }], applicationTemplate: [] } };
  const { result } = renderHook(() => useEventForm({ initialDraft: draft }));
  expect(result.current.sponsors[0].name).toBe("Still editing");
  expect(result.current.hasUnsavedChanges).toBe(false);
});


it("preserves saved question identity during a branding save", async () => {
  const question = { id: "question-1", event_id: event.id, created_at: null, updated_at: null, question: "Why?", description: null, response_type: "short_text" as const, is_required: false, sort_order: 0, max_char_limit: null, response_options: [], restrict_file_types: false, allowed_file_types: [], max_file_size_bytes: null, retired_at: null, content_edited_at: null };
  const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event, initialApplicationQuestions: [question], initialCheckInSessions: [{ id: "session-1", event_id: event.id, agenda_item_id: null, created_at: null, updated_at: null, name: "Doors", start_time: event.starts_at, end_time: event.ends_at }] }));
  act(() => result.current.handleFieldChange("event_colour", "#C983C7"));
  await act(async () => { await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>); });
  expect(result.current.error).toBeNull();
  expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({ applicationQuestions: [expect.objectContaining({ id: question.id, max_char_limit: null, response_options: null, allowed_file_types: null })] }));
});


describe("event configuration editing", () => {
  it("follows the name until the URL is deliberately edited, including after draft save", async () => {
    const { result } = renderHook(() => useEventForm({}));
    act(() => fillComplete(result.current));
    expect(result.current.formState.page_slug).toBe("design-sprint");
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
    act(() => result.current.handleFieldChange("name", "New Name"));
    expect(result.current.formState.page_slug).toBe("new-name");
    act(() => result.current.handleFieldChange("page_slug", "custom-url"));
    act(() => result.current.handleFieldChange("name", "Another Name"));
    expect(result.current.formState.page_slug).toBe("custom-url");
  });
  it("does not reset source-event settings when resuming an older working document", () => {
    const source = { ...event, slug: "original-url", marketing_url: "https://existing.example.com", is_featured: true };
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: source, initialDraft: { id: "old-draft", revision: 1, document: { version: 1, formState: { ...defaultFormState, name: "Old document name", pricing_mode: "legacy", configuration_initialized: false }, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] } } }));
    expect(result.current.formState).toMatchObject({ name: "Old document name", page_slug: "original-url", marketing_mode: "external", marketing_url: "https://existing.example.com", is_featured: true });
  });
  it("keeps a saved automatic URL following the name after reloading an event", () => {
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: { ...event, configured_slug: "scheduled-event", configured_slug_edited: false } }));
    act(() => result.current.handleFieldChange("name", "Renamed Event"));
    expect(result.current.formState.page_slug).toBe("renamed-event");
  });
  it("loads saved member prices and sends them back with a paid save, or none with a free one", async () => {
    const priced = { ...event, regular_price: 10, member_price: 0, configured_pricing_mode: "paid", configured_price: 10, tier_prices: { a: 7 } };
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: priced }));
    expect(result.current.formState.tier_prices).toEqual({ a: "7" });
    act(() => { fillComplete(result.current); result.current.handleFieldChange("pricing_mode", "paid"); result.current.handleFieldChange("pricing_amount", "10"); result.current.handleFieldChange("tier_prices", { a: "7", b: "2.50" }); });
    await act(async () => { await result.current.handleSaveDraft(false); });
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ configured_price: 10, tier_prices: { a: 7, b: 2.5 } }) }));
    act(() => result.current.handleFieldChange("pricing_mode", "free"));
    await act(async () => { await result.current.handleSaveDraft(false); });
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ configured_price: 0, tier_prices: {} }) }));
  });
  it("checks who a price change affects only when a save changes a price, on every kind of save", async () => {
    const priced = { ...event, status: "draft" as const, publish_at: null, regular_price: 10, member_price: 0, configured_pricing_mode: "paid", configured_price: 10, tier_prices: { a: 7 } };
    const change = { registered: 1, paidTickets: 0, heldOffers: 0, decisionsReleased: true, paymentsInProgress: 0, lowers: false };
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: priced }));
    act(() => { fillComplete(result.current); result.current.handleFieldChange("pricing_mode", "paid"); result.current.handleFieldChange("pricing_amount", "10.00"); result.current.handleFieldChange("tier_prices", { a: "7.0" }); });
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
    expect(checkEventPriceChangeAction).not.toHaveBeenCalled();

    act(() => result.current.handleFieldChange("tier_prices", { a: "8" }));
    vi.mocked(saveAdminEventAction).mockClear();
    for (const save of [
      () => result.current.handleSaveDraft(false),
      () => result.current.handlePublication("publish"),
      () => result.current.handlePublication("schedule", "2099-07-01T09:00"),
    ]) {
      vi.mocked(checkEventPriceChangeAction).mockResolvedValueOnce(change);
      let saved: Promise<boolean>;
      await act(async () => { saved = save(); });
      expect(result.current.priceChange.pending).toEqual(change);
      await act(async () => { result.current.priceChange.answer(false); expect(await saved).toBe(false); });
      expect(result.current.priceChange.pending).toBeNull();
      expect(result.current.isSubmitting).toBe(false);
      expect(result.current.formState).toMatchObject({ status: "draft", tier_prices: { a: "8" } });
    }
    expect(checkEventPriceChangeAction).toHaveBeenCalledTimes(3);
    expect(saveAdminEventAction).not.toHaveBeenCalled();
  });
  it("hydrates saved configuration and preserves both legacy effective amounts", () => {
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: { ...event, slug: "original", regular_price: 20, member_price: 5, configured_pricing_mode: "paid", configured_price: 12.5, configured_marketing_mode: "external", configured_marketing_url: "https://devpost.com/design", configured_slug: "saved-url", is_featured: true } }));
    expect(result.current.formState).toMatchObject({ pricing_mode: "paid", pricing_amount: "12.5", regular_price: "20", member_price: "5", marketing_mode: "external", marketing_url: "https://devpost.com/design", page_slug: "saved-url", is_featured: true });
  });
});

describe("event form application questions", () => {
  const checkIn = {
    id: "check-in-1",
    agenda_item_id: null, created_at: null,
    updated_at: null,
    event_id: event.id,
    name: "Doors",
    start_time: "2024-07-01T17:00:00Z",
    end_time: "2024-07-01T18:00:00Z",
  };
  const saved = {
    id: "question-1",
    event_id: event.id,
    question: "Why?",
    description: null,
    response_type: "long_text",
    is_required: true,
    sort_order: 0,
    max_char_limit: 500,
    response_options: null,
    restrict_file_types: false,
    allowed_file_types: null,
    max_file_size_bytes: null,
    created_at: null,
    updated_at: null,
  } as EventApplicationQuestionRow;
  const submit = (result: { current: ReturnType<typeof useEventForm> }) =>
    act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
    });
  const sentIds = (call: number) =>
    vi.mocked(saveAdminEventAction).mock.calls[call][0].applicationQuestions.map(
      (question) => question.id
    );

  it("sends saved question ids and adopts the ids of new ones", async () => {
    vi.mocked(saveAdminEventAction).mockResolvedValue({
      id: event.id,
      checkInSessionIds: ["check-in-1"],
      questionIds: ["question-1", "question-2"],
    });
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: { ...event, publish_at: null },
      initialCheckInSessions: [checkIn],
      initialApplicationQuestions: [saved],
    }));
    act(() => result.current.addApplicationQuestion("short_text"));
    act(() => result.current.updateApplicationQuestion(1, "question", "Team?"));

    await submit(result);
    expect(result.current.error).toBeNull();
    expect(sentIds(0)).toEqual(["question-1", null]);

    // Saving again updates the new question rather than adding it twice.
    await submit(result);
    expect(sentIds(1)).toEqual(["question-1", "question-2"]);
  });

  it("shows a refused question change", async () => {
    vi.mocked(saveAdminEventAction).mockResolvedValue({
      error: '"Why?" has answers on submitted applications, so it cannot be removed.',
    });
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: { ...event, publish_at: null },
      initialCheckInSessions: [checkIn],
      initialApplicationQuestions: [saved],
    }));
    act(() => result.current.removeApplicationQuestion(0));

    await submit(result);
    expect(result.current.error).toMatch(/cannot be removed/);
    expect(result.current.successMessage).toBeNull();
  });
});

describe("event form check-in sessions", () => {
  const doors = {
    id: "check-in-1",
    agenda_item_id: null, created_at: null,
    updated_at: null,
    event_id: event.id,
    name: "Doors",
    start_time: "2024-07-01T17:00:00Z",
    end_time: "2024-07-01T18:00:00Z",
  };
  const workshop = { ...doors, id: "check-in-2", name: "Workshop" };
  const submit = (result: { current: ReturnType<typeof useEventForm> }) =>
    act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
    });
  const sent = (call: number) =>
    vi.mocked(saveAdminEventAction).mock.calls[call][0].checkInSessions;

  it("sends saved session ids and adopts the ids of new ones", async () => {
    vi.mocked(saveAdminEventAction).mockResolvedValue({
      id: event.id,
      checkInSessionIds: ["check-in-1", "check-in-3"],
      questionIds: [],
    });
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: { ...event, publish_at: null },
      initialCheckInSessions: [doors],
    }));
    act(() => { const config = result.current.formState.date_location!;
      result.current.handleFieldChange("date_location", { ...config, dates: [{ ...config.dates[0], items: [{ ...config.dates[0].items![0], end: "12:00" }, { ...config.dates[0].items![0], key: crypto.randomUUID(), session_id: null, start: "12:00", end: "13:00", label: "Lunch" }] }] });
    });

    await submit(result);
    expect(result.current.error).toBeNull();
    expect(sent(0)).toEqual([
      {
        id: "check-in-1",
        name: "Doors",
        start_time: "2024-07-01T17:00:00.000Z",
        end_time: "2024-07-01T19:00:00.000Z",
      },
      {
        id: null,
        name: "Lunch",
        start_time: "2024-07-01T19:00:00.000Z",
        end_time: "2024-07-01T20:00:00.000Z",
      },
    ]);

    // Saving again updates the new session rather than adding it twice.
    await submit(result);
    expect(sent(1).map((session) => session.id)).toEqual(["check-in-1", "check-in-3"]);
  });

  it("leaves a removed session out, and shows a refused removal", async () => {
    const message =
      'Attendees have already checked in to "Workshop", so it cannot be removed.';
    vi.mocked(saveAdminEventAction).mockResolvedValue({ error: message });
    const { result } = renderHook(() => useEventForm({
      eventId: event.id,
      initialEvent: { ...event, publish_at: null },
      initialCheckInSessions: [doors, workshop],
    }));
    act(() => { const config = result.current.formState.date_location!; result.current.handleFieldChange("date_location", { ...config, dates: config.dates.slice(0, 1) }); });

    await submit(result);
    expect(sent(0).map((session) => session.id)).toEqual(["check-in-1"]);
    expect(result.current.error).toBe(message);
    expect(result.current.successMessage).toBeNull();
  });
});


it("loads staff-only timing and sends Pacific moments separately from event and offer fields", async () => {
  vi.mocked(saveAdminEventAction).mockResolvedValue({ id: event.id, checkInSessionIds: ["session-1"], questionIds: [] });
  const settings = { event_id: event.id, decisions_release_at: "2026-11-16T18:00:00Z", confirmation_deadline: "2026-11-17T18:00:00Z", questions_locked_at: null, offer_window_days: null, offer_deadline_time: null, last_offer_expires_at: null, decision_messages: {} };
  const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event, initialApplicationSettings: settings, initialCheckInSessions: [{ id: "session-1", event_id: event.id, agenda_item_id: null, created_at: null, updated_at: null, name: "Doors", start_time: event.starts_at, end_time: event.ends_at }] }));
  expect(result.current.formState.decisions_release_at).toBe("2026-11-16T11:00");
  act(() => result.current.handleFieldChange("confirmation_deadline", "2026-11-18T11:00"));
  await act(async () => { await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>); });
  expect(result.current.error).toBeNull();
  expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ applicationTiming: { decisions_release_at: "2026-11-16T18:00:00.000Z", confirmation_deadline: "2026-11-18T18:00:00.000Z" } }));
});

it("refuses to save an incomplete application or incomplete timing", async () => {
  const { result } = renderHook(() => useEventForm({ eventId: draftEvent.id, initialEvent: draftEvent }));
  act(() => {
    result.current.handleFieldChange("requires_application", true);
    result.current.addApplicationQuestion("dropdown");
    result.current.handleFieldChange("decisions_release_at", "2099-01-01T");
  });
  await act(async () => { expect(await result.current.handleSaveDraft()).toBe(false); });
  expect(result.current.error).not.toBeNull();
  expect(saveAdminEventAction).not.toHaveBeenCalled();
  expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
});

it.each(["new schedule", "cleared hidden schedule"])("requires a complete release before saving a %s", async (scenario) => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const release = scenario === "cleared hidden schedule" ? "2099-01-01T17:00:00Z" : null;
  const question: EventApplicationQuestionRow = {
    id: "question-1", event_id: event.id, created_at: null, updated_at: null,
    question: "Why?", description: null, response_type: "short_text", is_required: false,
    sort_order: 0, max_char_limit: 500, response_options: null, restrict_file_types: false,
    allowed_file_types: null, max_file_size_bytes: null, retired_at: null, content_edited_at: null,
  };
  function Form() {
    const form = useEventForm({
      eventId: event.id, initialEvent: { ...draftEvent, requires_application: true },
      initialApplicationQuestions: [question],
      initialApplicationSettings: {
        event_id: event.id, decisions_release_at: release, confirmation_deadline: null,
        questions_locked_at: null, offer_window_days: null, offer_deadline_time: null, last_offer_expires_at: null, decision_messages: {},
      },
    });
    return createElement("form", { onSubmit: form.handleSubmit },
      createElement(ApplicationTiming, {
        state: form.formState, onChange: form.handleFieldChange, showErrors: form.publishAttempted,
        savedReleaseAt: release, decidedApplications: release ? 3 : 0,
      }),
      createElement("button", { type: "submit" }, "Save event"));
  }
  render(createElement(Form));
  const toggle = screen.getByRole("switch", { name: "Release decisions at a set time" });
  if (release) {
    for (const label of ["Release decisions on", "Release decisions on time"]) {
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
    }
  } else {
    fireEvent.click(toggle);
  }
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save event" })); });
  expect(screen.getAllByText(/valid, unambiguous Pacific/).length).toBeGreaterThan(0);
  expect(saveAdminEventAction).not.toHaveBeenCalled();
  expect(saveAdminEventDraftAction).not.toHaveBeenCalled();

  const date = screen.getByLabelText("Release decisions on");
  fireEvent.change(date, { target: { value: "01/02/2099" } });
  fireEvent.blur(date);
  const time = screen.getByLabelText("Release decisions on time");
  fireEvent.change(time, { target: { value: "10 am" } });
  fireEvent.blur(time);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save event" })); });
  await waitFor(() => expect(saveAdminEventAction).toHaveBeenCalledOnce());
  expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({
    applicationTiming: { decisions_release_at: "2099-01-02T17:00:00.000Z", confirmation_deadline: null },
  }));
});

describe("drafts with saved event children", () => {
  const storedEvent = { ...event, publish_at: null, description_rich: [{ type: "paragraph", spans: [{ text: event.description! }] }], header_image_url: "https://example.test/header.png", header_colour: null, event_colour: "#C983C7" };
  const session = { id: "session-1", event_id: event.id, agenda_item_id: null, created_at: null, updated_at: null, name: "Doors", start_time: event.starts_at, end_time: event.ends_at };
  const question = { id: "question-1", event_id: event.id, created_at: null, updated_at: null, question: "Why?", description: null, response_type: "short_text" as const, is_required: false, sort_order: 0, max_char_limit: 500, response_options: null, restrict_file_types: false, allowed_file_types: null, max_file_size_bytes: null, retired_at: null, content_edited_at: null };
  const options = { eventId: event.id, initialEvent: storedEvent, initialCheckInSessions: [session], initialApplicationQuestions: [question] };
  const submit = (result: { current: ReturnType<typeof useEventForm> }) => act(async () => {
    await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
  });

  it("uses the canonical URL and event revision returned by Save draft for subsequent publication", async () => {
    const { result } = renderHook(() => useEventForm({ ...options, initialEvent: { ...storedEvent, configured_slug_edited: false } }));
    act(() => result.current.handleFieldChange("name", "Workshop"));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ id: event.id, revision: 7, pageSlug: "workshop-1", checkInSessionIds: [session.id], questionIds: [question.id] });
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
    expect(result.current.formState.page_slug).toBe("workshop-1");
    expect(result.current.hasUnsavedChanges).toBe(false);
    await submit(result);
    expect(result.current.error).toBeNull();
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 7, draftId: undefined, event: expect.objectContaining({ configured_slug: "workshop-1", status: "active" }) }));
  });

  it("loads branding and formatting and saves a draft with its children's IDs", async () => {
    const { result } = renderHook(() => useEventForm(options));
    expect(result.current.formState).toMatchObject({ description_rich: storedEvent.description_rich, header_image_url: storedEvent.header_image_url, header_colour: "", event_colour: storedEvent.event_colour });
    act(() => result.current.handleFieldChange("name", "Working title"));
    vi.mocked(saveAdminEventAction).mockResolvedValue({ id: event.id, checkInSessionIds: [session.id], questionIds: [question.id] });
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(vi.mocked(saveAdminEventAction).mock.calls[0][0]).toMatchObject({ draftId: undefined, event: { name: "Working title", status: "draft" }, checkInSessions: [{ id: session.id }], applicationQuestions: [{ id: question.id }] });
    expect(result.current.formState.date_location).toMatchObject({ location: { address: storedEvent.location_address }, dates: [{ session_id: session.id }] });
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  it("preserves changed work and draft identity on a refused event save, then adopts IDs on success", async () => {
    const document = { version: 1 as const, formState: formStateFromEvent(storedEvent), checkInEvents: checkInDraftsFromRows([session]), mentors: [], sponsors: [], applicationTemplate: questionsFromRows([question]) };
    const { result } = renderHook(() => useEventForm({ ...options, initialDraft: { id: "saved-draft", revision: 2, document } }));
    act(() => result.current.handleFieldChange("name", "Keep my edits"));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Question has answers" });
    await submit(result);
    expect(result.current.error).toBe("Question has answers");
    expect(result.current.formState.name).toBe("Keep my edits");
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.successMessage).toBeNull();
    vi.mocked(saveAdminEventAction).mockResolvedValue({ id: event.id, checkInSessionIds: [session.id], questionIds: [question.id] });
    await submit(result);
    expect(vi.mocked(saveAdminEventAction).mock.calls[1][0]).toMatchObject({ draftId: "saved-draft", draftRevision: 2 });
    expect(result.current.error).toBeNull();
    expect(result.current.checkInEvents[0].id).toBe(session.id);
    expect(result.current.applicationTemplate[0].id).toBe(question.id);
    expect(result.current.hasUnsavedChanges).toBe(false);
  });
});

it("recovers team settings from an event when an older working document has no team fields", async () => {
  const source = { ...event, teams_enabled: true, min_team_size: 2, max_team_size: 4, team_deadline: "2026-11-16T18:00:00Z" };
  const oldState = { ...formStateFromEvent(source) };
  for (const key of ["teams_configuration_initialized", "teams_enabled", "min_team_size", "max_team_size", "team_deadline"]) delete (oldState as unknown as Record<string, unknown>)[key];
  const document = parseWorkingDocument({ version: 1, formState: oldState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] });
  const { result } = renderHook(() => useEventForm({ eventId: source.id, initialEvent: source, initialDraft: { id: "old-draft", revision: 1, document } }));
  expect(result.current.formState).toMatchObject({ teams_enabled: true, min_team_size: "2", max_team_size: "4", team_deadline: "2026-11-16T11:00", teams_configuration_initialized: true });
  act(() => result.current.handleFieldChange("max_team_size", "5"));
  expect(result.current.hasUnsavedChanges).toBe(true);
});

it("retains hidden team settings when a draft save applies them", async () => {
  const source = { ...draftEvent, teams_enabled: true, min_team_size: 2, max_team_size: 4, team_deadline: "2026-11-16T18:00:00Z" };
  const { result } = renderHook(() => useEventForm({ eventId: source.id, initialEvent: source }));
  act(() => result.current.handleFieldChange("teams_enabled", false));
  await act(async () => { expect(await result.current.handleSaveDraft()).toBe(true); });
  expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
  expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ status: "draft", teams_enabled: false, min_team_size: 2, max_team_size: 4, team_deadline: "2026-11-16T18:00:00.000Z" }) }));
});

it("starts new schedules off and restores old drafts from the event's saved choice", () => {
  const fresh = renderHook(() => useEventForm({}));
  expect(fresh.result.current.formState.agenda_enabled).toBe(false);
  fresh.unmount();
  const oldState = Object.fromEntries(Object.entries(defaultFormState).filter(([key]) => !["agenda_enabled", "schedule_configuration_initialized"].includes(key)));
  const document = parseWorkingDocument({ version: 1, formState: oldState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] });
  for (const enabled of [true, false]) {
    const reopened = renderHook(() => useEventForm({ eventId: event.id, initialEvent: { ...event, agenda_enabled: enabled }, initialDraft: { id: "old-draft", revision: 1, document } }));
    expect(reopened.result.current.formState.agenda_enabled).toBe(enabled);
    reopened.unmount();
  }
});

it.each([true, false])("saves schedule visibility %s through a draft save, keeping it after a failure", async enabled => {
  const source = { ...draftEvent, agenda_enabled: !enabled };
  const { result } = renderHook(() => useEventForm({ eventId: source.id, initialEvent: source }));
  act(() => result.current.handleFieldChange("agenda_enabled", enabled));
  expect(result.current.hasUnsavedChanges).toBe(true);
  vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Offline" });
  await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(false); });
  expect(result.current.error).toBe("Offline");
  expect(result.current.formState.agenda_enabled).toBe(enabled);
  await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
  expect(result.current.error).toBeNull();
  expect(result.current.hasUnsavedChanges).toBe(false);
  expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ agenda_enabled: enabled, status: "draft" }) }));
});

describe("builder publication commands", () => {
  it.each([false, true])("saves repeatedly after reverting an event, applying each save (publish in this session: %s)", async publishFirst => {
    const existing = { ...event, status: publishFirst ? "draft" as const : "active" as const, publish_at: null, revision: 6, working_revision: 3, configured_slug: event.slug, configured_slug_edited: false };
    const initialDraft = publishFirst ? { id: existing.id, revision: 3, document: { version: 1 as const, formState: formStateFromEvent(existing), checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] } } : null;
    const { result } = renderHook(() => useEventForm({ eventId: existing.id, initialEvent: existing, initialDraft }));
    let revision = 6;
    vi.mocked(saveAdminEventAction).mockImplementation(async input => {
      if (input.expectedRevision !== revision) return { error: "This event changed in another tab. Reload before saving." };
      return { id: existing.id, revision: ++revision, checkInSessionIds: [], questionIds: [] };
    });
    if (publishFirst) await act(async () => { expect(await result.current.handlePublication("publish")).toBe(true); });
    await act(async () => { expect(await result.current.handlePublication("revert")).toBe(true); });
    expect(result.current.urlLocked).toBe(true);
    for (const name of ["First draft edit", "Second draft edit"]) {
      act(() => result.current.handleFieldChange("name", name));
      expect(result.current.formState.page_slug).toBe(existing.slug);
      await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(true); });
      expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: existing.id, event: expect.objectContaining({ name, status: "draft" }) }));
      expect(result.current.error).toBeNull();
      expect(result.current.hasUnsavedChanges).toBe(false);
    }
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(revision).toBe(publishFirst ? 10 : 9);
  });

  it("reverts a published event with current edits using the loaded revision and updates draft controls", async () => {
    const live = { ...event, status: "active" as const, publish_at: null, revision: 4 };
    const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
    act(() => result.current.handleFieldChange("name", "Revised event"));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ id: live.id, revision: 5, checkInSessionIds: [], questionIds: [] });
    await act(async () => { expect(await result.current.handlePublication("revert")).toBe(true); });
    expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({
      eventId: live.id,
      expectedRevision: 4,
      expectedPublication: { status: "active", publish_at: null },
      event: expect.objectContaining({ name: "Revised event", status: "draft", publish_at: null }),
    }));
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
    expect(result.current.publication).toEqual({ status: "draft", publish_at: null });
    expect(result.current.formState.status).toBe("draft");
    expect(result.current.showDraftSaved).toBe(true);
    expect(result.current.publicationSuccess).toBeNull();
    expect(result.current.hasUnsavedChanges).toBe(false);
    await act(async () => { expect(await result.current.handlePublication("publish")).toBe(true); });
    expect(saveAdminEventAction).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 5, expectedPublication: { status: "draft", publish_at: null }, event: expect.objectContaining({ status: "active" }) }));
  });

  it("keeps a failed revert published with edits intact and retries the revert", async () => {
    const live = { ...event, status: "active" as const, publish_at: null };
    const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
    act(() => result.current.handleFieldChange("name", "Keep my edits"));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Connection lost" });
    await act(async () => { expect(await result.current.handlePublication("revert")).toBe(false); });
    expect(result.current.publication.status).toBe("active");
    expect(result.current.showDraftSaved).toBe(false);
    expect(result.current.formState.name).toBe("Keep my edits");
    expect(result.current.hasUnsavedChanges).toBe(true);
    const options = vi.mocked(toast.error).mock.calls.at(-1)![1]!;
    await act(async () => { options.action!.onClick(); });
    expect(result.current.publication.status).toBe("draft");
    expect(result.current.showDraftSaved).toBe(true);
  });

  it("refuses to revert a past event", async () => {
    const live = { ...event, status: "active" as const, publish_at: null, ends_at: "2020-01-01T19:00:00Z" };
    const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
    await act(async () => { expect(await result.current.handlePublication("revert")).toBe(false); });
    expect(saveAdminEventAction).not.toHaveBeenCalled();
    expect(result.current.publication.status).toBe("active");
  });

  it("reveals required issues only after attempting to save or publish", async () => {
    const { result } = renderHook(() => useEventForm({}));
    expect(result.current.publishAttempted).toBe(false);
    expect(result.current.validation.issues.some(issue => issue.required)).toBe(true);
    await act(async () => { expect(await result.current.handleSaveDraft(false)).toBe(false); });
    expect(result.current.publishAttempted).toBe(true);
    expect(result.current.validationAttempt).toBe(1);
    await act(async () => { expect(await result.current.handlePublication("publish")).toBe(false); });
    expect(result.current.validationAttempt).toBe(2);
    expect(saveAdminEventAction).not.toHaveBeenCalled();
    expect(saveAdminEventDraftAction).not.toHaveBeenCalled();
  });
  it("sends the loaded lifecycle precondition and reports the actual saved outcome", async () => {
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event }));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ id: event.id, checkInSessionIds: [], questionIds: [], publication: { id: event.id, name: "Saved name", status: "active", publish_at: null, registration_opens_at: event.registration_opens_at, registration_closes_at: null } });
    await act(async () => { expect(await result.current.handlePublication("publish")).toBe(true); });
    expect(vi.mocked(saveAdminEventAction).mock.calls.at(-1)![0]).toMatchObject({ expectedPublication: { status: "draft", publish_at: event.publish_at }, event: { status: "active", publish_at: null } });
    expect(result.current.publicationSuccess).toMatchObject({ name: "Saved name", status: "active" });
    expect(result.current.hasUnsavedChanges).toBe(false);
  });
  it("retains scheduled edits after failure and retries the latest values", async () => {
    const { result } = renderHook(() => useEventForm({ eventId: event.id, initialEvent: event }));
    act(() => result.current.handleFieldChange("name", "Edited name"));
    vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ error: "Connection lost" });
    await act(async () => { expect(await result.current.handlePublication("save")).toBe(false); });
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(result.current.publicationSuccess).toBeNull();
    const options = vi.mocked(toast.error).mock.calls.at(-1)![1]!;
    expect(options.duration).toBe(Infinity);
    act(() => result.current.handleFieldChange("name", "Edited after failure"));
    await act(async () => { options.action!.onClick(); });
    expect(vi.mocked(saveAdminEventAction).mock.calls.at(-1)![0].event.name).toBe("Edited after failure");
  });
});

it("keeps live edits local, discards to the saved snapshot, then updates its revision and success state", async () => {
  const live = { ...event, status: "active" as const, publish_at: null, revision: 4 };
  const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
  act(() => result.current.handleFieldChange("name", "Unsaved name"));
  expect(saveAdminEventAction).not.toHaveBeenCalled();
  expect(result.current.hasUnsavedChanges).toBe(true);
  act(() => result.current.handleDiscardChanges());
  expect(result.current.formState.name).toBe(live.name);
  expect(result.current.hasUnsavedChanges).toBe(false);
  act(() => result.current.handleFieldChange("name", "Updated name"));
  vi.mocked(saveAdminEventAction).mockResolvedValueOnce({ id: live.id, revision: 5, checkInSessionIds: [], questionIds: [] });
  await act(async () => { expect(await result.current.handlePublication("save")).toBe(true); });
  expect(saveAdminEventAction).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4, operationId: expect.any(String) }));
  expect(result.current.publicationSuccess?.updated).toBe(true);
  expect(result.current.hasUnsavedChanges).toBe(false);
  act(() => result.current.handleFieldChange("name", "Another edit"));
  act(() => result.current.handleDiscardChanges());
  expect(result.current.formState.name).toBe("Updated name");
});

it("recovers an acknowledged commit after response loss without writing a second event", async () => {
  const { recoverAdminEventMutationAction } = await import("@/features/admin/actions");
  const live = { ...event, status: "active" as const, publish_at: null, revision: 1 };
  const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
  act(() => result.current.handleFieldChange("name", "Committed name"));
  vi.mocked(saveAdminEventAction).mockRejectedValueOnce(new Error("Response lost"));
  vi.mocked(recoverAdminEventMutationAction).mockResolvedValueOnce({ id: live.id, revision: 2, checkInSessionIds: [], questionIds: [] });
  await act(async () => { expect(await result.current.handlePublication("save")).toBe(true); });
  expect(saveAdminEventAction).toHaveBeenCalledTimes(1);
  expect(result.current.hasUnsavedChanges).toBe(false);
  expect(result.current.formState.name).toBe("Committed name");
});

it("locks ended content and saves only resources despite historical publication validation", async () => {
  const { savePastEventResourcesAction } = await import("@/features/admin/actions");
  const live = { ...event, status: "active" as const, publish_at: null, revision: 1, ends_at: "2020-01-01T19:00:00Z" };
  const { result } = renderHook(() => useEventForm({ eventId: live.id, initialEvent: live }));
  expect(result.current.past).toBe(true);
  act(() => result.current.handleFieldChange("name", "Forged edit"));
  expect(result.current.formState.name).toBe(live.name);
  const content = { revision: 0, sections: [], links: [{ id: crypto.randomUUID(), type: "event_recap" as const, label: "Recap", url: "https://example.test/recap", visibility: "after_event" as const }] };
  act(() => result.current.handleFieldChange("content", content));
  vi.mocked(savePastEventResourcesAction).mockResolvedValueOnce({ id: live.id, revision: 2, content, checkInSessionIds: [], questionIds: [] });
  await act(async () => { expect(await result.current.handlePublication("save")).toBe(true); });
  expect(saveAdminEventAction).not.toHaveBeenCalled();
  expect(savePastEventResourcesAction).toHaveBeenCalled();
});

it("becomes Past only at the saved final end while retaining its published status", () => {
  vi.restoreAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2024-07-01T17:59:59Z"));
  try {
    const live = { ...event, status: "active" as const, publish_at: null };
    const { result } = renderHook(() => useEventForm({ eventId:live.id,initialEvent:live }));
    expect(result.current.past).toBe(false);
    act(() => { vi.advanceTimersByTime(1001); });
    expect(result.current.past).toBe(true);
    expect(result.current.publication.status).toBe("active");
  } finally { vi.useRealTimers(); }
});


it.each(["setPendingImageFile", "setPendingHeaderFile"] as const)("includes pending images in dirty state through %s", setter => {
  const { result } = renderHook(() => useEventForm({}));
  expect(result.current.hasUnsavedChanges).toBe(false);
  act(() => result.current[setter](new File(["image"], "event.png", { type: "image/png" })));
  expect(result.current.hasUnsavedChanges).toBe(true);
  act(() => result.current[setter](null));
  expect(result.current.hasUnsavedChanges).toBe(false);
});
