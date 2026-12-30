import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withFixtures, type Fixtures } from "@/test/integration";
import { eventPriceFor } from "@/features/events/lib/event-rules";
import { fetchEventDraft, saveEventDraft } from "@/lib/supabase-helpers/event-drafts";
import { initializeEventCheckout } from "@/lib/supabase-helpers/event-tickets";
import { fetchEventPriceImpact } from "@/lib/supabase-helpers/event-price-impact";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import { defaultFormState } from "./components/event-form/event-form-schema";
import type { EventUpdate } from "@/lib/supabase/models";
import type { EventWorkingDocument } from "./lib/event-working-document";
import { workingDocumentSaveInput } from "./lib/event-working-save";

const paid = { configured_pricing_mode: "paid", configured_price: 10, status: "active" as const };

async function createTiers(f: Fixtures) {
  const tier = (key: string) => f.createMembershipType({ name: `${key} ${f.tag}`, slug: `${key}-${f.tag}` });
  return { innovator: await tier("innovator"), explorer: await tier("explorer") };
}

describe("member prices", () => {
  it("charges each student by their active membership when they check out, as the app quotes it", () => withFixtures(async f => {
    const { innovator, explorer } = await createTiers(f);
    const event = await f.createEvent({ ...paid, tier_prices: { [explorer.id]: 7 } });
    expect(event).toMatchObject({ pricing_policy: "figma", regular_price: 10, member_price: 0, tier_prices: { [explorer.id]: 7 } });
    for (const [label, profile, cents] of [
      ["explorer", { membership_type_id: explorer.id, membership_expires_at: "2099-01-01T00:00:00Z" }, 700],
      ["no price of its own", { membership_type_id: innovator.id, membership_expires_at: "2099-01-01T00:00:00Z" }, 0],
      ["expired", { membership_type_id: explorer.id, membership_expires_at: "2000-01-01T00:00:00Z" }, 1000],
      ["non-member", {}, 1000],
    ] as const) {
      const user = await f.createUser(profile);
      const attempt = { eventId: event.id, userId: user.id, idempotencyKey: `${label}-${f.tag}`, freeOnly: false };
      const { data: term } = await f.supabase.from("app_settings").select("membership_term_ends_at").maybeSingle();
      expect(eventPriceFor(event, user, term?.membership_term_ends_at ?? null).amount, label).toBe(cents / 100);
      if (cents) expect((await initializeEventCheckout(f.supabase, { ...attempt, expectedAmountCents: 0 })).failure_reason, label).toBe("PRICE_CHANGED");
      expect(await initializeEventCheckout(f.supabase, { ...attempt, expectedAmountCents: cents }), label).toMatchObject({ amount_cents: cents, failure_reason: null });
    }
  }));

  it("follows a membership bought between applying and confirming", () => withFixtures(async f => {
    const { explorer } = await createTiers(f);
    const event = await f.createEvent({ ...paid, requires_application: true, tier_prices: { [explorer.id]: 7 } });
    const user = await f.createUser();
    const offer = await f.supabase.from("event_applications").insert({ event_id: event.id, user_id: user.id, status: "accepted", offer_expires_at: "2099-01-01T00:00:00Z" });
    expect(offer.error).toBeNull();
    const quote = async () => (await f.supabase.rpc("event_checkout_amount", { p_event_id: event.id, p_user_id: user.id })).data;
    expect(await quote()).toBe(1000);
    const joined = await f.supabase.from("user_info").update({ membership_type_id: explorer.id, membership_expires_at: "2099-01-01T00:00:00Z" }).eq("id", user.id);
    expect(joined.error).toBeNull();
    expect(await quote()).toBe(700);
  }));

  it("refuses unusable amounts, unknown memberships and prices above the non-member price", () => withFixtures(async f => {
    const { explorer } = await createTiers(f);
    const event = await f.createEvent({ ...paid, tier_prices: { [explorer.id]: 7 } });
    const update = (values: EventUpdate) => f.supabase.from("events").update(values).eq("id", event.id);
    for (const [prices, message] of [
      [{ [explorer.id]: -1 }, /nonnegative/],
      [{ [explorer.id]: 1.001 }, /two decimal places/],
      [{ [explorer.id]: "7" }, /nonnegative/],
      [{ [explorer.id]: null }, /nonnegative/],
      [{ [explorer.id]: 10.01 }, /more than the non-member price/],
      [{ [randomUUID()]: 5 }, /doesn’t exist/],
    ] as const) {
      const { error } = await update({ tier_prices: prices });
      expect(error?.message).toMatch(message);
      expect(error?.hint).toBe("EVENT_TIER_PRICES_INVALID");
    }
    expect((await update({ tier_prices: [7] })).error).not.toBeNull();
    // Lowering the non-member price below a saved member price is the same mistake.
    expect((await update({ configured_price: 5 })).error?.message).toMatch(/more than the non-member price/);
    expect((await fetchEventById(f.supabase, event.id))?.tier_prices).toEqual({ [explorer.id]: 7 });
  }));

  it("keeps them through a save that omits them, and clears them on free events", () => withFixtures(async f => {
    const { explorer } = await createTiers(f);
    const tier_prices = { [explorer.id]: 7 };
    const event = await f.createEvent({ ...paid, tier_prices });
    expect((await f.supabase.from("events").update({ name: "Renamed", configured_pricing_mode: "paid", configured_price: 10 }).eq("id", event.id)).error).toBeNull();
    expect((await fetchEventById(f.supabase, event.id))?.tier_prices).toEqual(tier_prices);
    expect((await f.supabase.from("events").update({ configured_pricing_mode: "free", configured_price: 0 }).eq("id", event.id)).error).toBeNull();
    expect((await fetchEventById(f.supabase, event.id))?.tier_prices).toEqual({});
  }));

  it("configures a write that names only an amount, and an older draft, as Free or Paid", () => withFixtures(async f => {
    for (const [regular_price, configured_pricing_mode] of [[12, "paid"], [0, "free"]] as const) {
      const event = await f.createEvent({ slug: `amount-${regular_price}-${f.tag}`, regular_price, member_price: 5 });
      expect(event).toMatchObject({ pricing_policy: "figma", configured_pricing_mode, configured_price: regular_price, regular_price, member_price: 0 });
      const id = f.track("events", randomUUID());
      const formState = { name: `Older ${regular_price} ${f.tag}`, page_slug: `older-${regular_price}-${f.tag}`, slug_edited: true, pricing_mode: "legacy", regular_price: String(regular_price), member_price: "5" };
      const saved = await f.supabase.rpc("save_event_working_document", { p_id: id, p_event_id: null!, p_revision: 0, p_document: { version: 1, formState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] } });
      expect(saved.error).toBeNull();
      expect(await fetchEventById(f.supabase, id)).toMatchObject({ configured_pricing_mode, configured_price: regular_price, regular_price, member_price: 0 });
      expect((await fetchEventDraft(f.supabase, id))?.document.formState).toMatchObject({ pricing_mode: configured_pricing_mode, pricing_amount: String(regular_price) });
    }
  }));

  it("change while people are registered or hold offers, whose next checkout uses the new price", () => withFixtures(async f => {
    const { explorer } = await createTiers(f);
    const event = await f.createEvent({ ...paid, configured_pricing_mode: "free", configured_price: 0, requires_application: true });
    const question = await f.supabase.from("event_application_questions").insert({ event_id: event.id, question: "Why join?", response_type: "short_text", is_required: true }).select("id, question, response_type, is_required").single();
    if (question.error) throw question.error;
    const member = { membership_type_id: explorer.id, membership_expires_at: "2099-01-01T00:00:00Z" };
    const [going, accepted, paying] = [await f.createUser(member), await f.createUser(member), await f.createUser()];
    const release = async (decisions_release_at: string | null) => expect((await f.supabase.from("event_application_settings").upsert({ event_id: event.id, decisions_release_at }, { onConflict: "event_id" })).error).toBeNull();
    await release("2098-01-01T00:00:00Z");
    const offers = await f.supabase.from("event_applications").insert([going, accepted, paying].map(user => ({ event_id: event.id, user_id: user.id, status: "accepted" as const, offer_expires_at: "2099-01-01T00:00:00Z" })));
    expect(offers.error).toBeNull();
    const checkout = (user: { id: string }, cents: number, key = "new") => initializeEventCheckout(f.supabase, { eventId: event.id, userId: user.id, idempotencyKey: `${key}-${user.id}`, freeOnly: false, expectedAmountCents: cents });
    const free = await f.supabase.from("purchases").insert({ event_id: event.id, user_id: going.id, amount_cents: 0, currency: "CAD", status: "completed", fulfilled_at: new Date().toISOString(), kind: "event_ticket", idempotency_key: `new-${going.id}` }).select("id").single();
    if (free.error) throw free.error;
    expect((await f.supabase.from("event_tickets").insert({ event_id: event.id, user_id: going.id, purchase_id: free.data.id })).error).toBeNull();
    expect(await fetchEventPriceImpact(f.supabase, event.id)).toEqual({ registered: 1, paidTickets: 0, heldOffers: 2, decisionsReleased: false, paymentsInProgress: 0 });

    const current = (await fetchEventById(f.supabase, event.id))!;
    const saved = await f.supabase.rpc("save_admin_event_builder", {
      p_event_id: event.id, p_draft_id: null!, p_draft_revision: 0, p_slug: null!, p_expected_image_url: null!, p_expected_header_image_url: null!,
      p_event: { name: current.name, configured_pricing_mode: "paid", configured_price: 10, tier_prices: { [explorer.id]: 7 }, _operation_id: randomUUID(), _expected_revision: current.revision } as never,
      p_check_in_sessions: [], p_application_questions: [question.data], p_mentors: [], p_sponsors: [],
    });
    expect(saved.error).toBeNull();
    expect(await fetchEventById(f.supabase, event.id)).toMatchObject({ regular_price: 10, tier_prices: { [explorer.id]: 7 } });

    await release(null);
    expect((await checkout(accepted, 0)).failure_reason).toBe("PRICE_CHANGED");
    expect((await f.supabase.rpc("event_checkout_amount", { p_event_id: event.id, p_user_id: accepted.id })).data).toBe(700);
    const pending = await checkout(paying, 1000);
    expect(pending).toMatchObject({ amount_cents: 1000, failure_reason: null });
    expect(await fetchEventPriceImpact(f.supabase, event.id)).toMatchObject({ registered: 1, decisionsReleased: true, paymentsInProgress: 1 });
    expect((await f.supabase.from("events").update({ configured_price: 12, tier_prices: { [explorer.id]: 5 } }).eq("id", event.id)).error).toBeNull();
    const amounts = await f.supabase.from("purchases").select("id, amount_cents").eq("event_id", event.id);
    expect(Object.fromEntries(amounts.data!.map(row => [row.id, row.amount_cents]))).toEqual({ [free.data.id]: 0, [pending.purchase_id!]: 1000 });
    expect((await checkout(going, 0)).purchase_id).toBe(free.data.id);
  }));
  it("saves an unfinished draft exactly as typed, projects only usable amounts, then publishes", () => withFixtures(async f => {
    const db = f.supabase;
    const { innovator, explorer } = await createTiers(f);
    const id = f.track("events", randomUUID());
    const tier_prices: Record<string, string> = { [explorer.id]: "7.00", [innovator.id]: "12", [randomUUID()]: "3" };
    const document: EventWorkingDocument = {
      version: 1,
      formState: { ...defaultFormState, name: `Member prices ${f.tag}`, short_description: "Prices", description: "Prices by membership.", max_capacity: "10", pricing_mode: "paid", pricing_amount: "10", tier_prices },
      checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [],
    };
    const first = await saveEventDraft(db, id, null, 0, document, 0, randomUUID());
    expect((await fetchEventDraft(db, id))?.document.formState.tier_prices).toEqual(tier_prices);
    // The columns themselves: `fetchEventById` reads a draft through its document.
    const columns = async () => (await db.from("events").select("regular_price, tier_prices").eq("id", id).single()).data;
    expect(await columns()).toEqual({ regular_price: 10, tier_prices: { [explorer.id]: 7 } });

    // Without a non-member price there is nothing to hold them to yet.
    const unpriced = { ...document, formState: { ...document.formState, page_slug: first.document.formState.page_slug, pricing_amount: "", tier_prices: { [explorer.id]: "abc" } } };
    const second = await saveEventDraft(db, id, id, first.revision, unpriced, first.eventRevision, randomUUID());
    expect(await columns()).toEqual({ regular_price: null, tier_prices: {} });

    const finished = { ...unpriced, formState: { ...unpriced.formState, pricing_amount: "10", tier_prices: { [explorer.id]: "7.00", [innovator.id]: "0.00" } } };
    await saveEventDraft(db, id, id, second.revision, finished, second.eventRevision, randomUUID());
    const input = workingDocumentSaveInput((await fetchEventById(db, id))!, {
      status: "active", publish_at: null, starts_at: "2099-08-01T18:00:00Z", ends_at: "2099-08-01T20:00:00Z", registration_opens_at: null, registration_closes_at: null,
    })!;
    const published = await db.rpc("save_admin_event_builder", {
      p_event_id: id, p_draft_id: id, p_draft_revision: input.draftRevision!, p_slug: null!, p_expected_image_url: null!, p_expected_header_image_url: null!,
      p_event: { ...input.event, status: "active", _operation_id: randomUUID(), _expected_revision: input.expectedRevision } as never,
      p_check_in_sessions: [], p_application_questions: [], p_mentors: [], p_sponsors: [],
    });
    expect(published.error).toBeNull();
    expect(await fetchEventById(db, id)).toMatchObject({ status: "active", working_document: null, regular_price: 10, tier_prices: { [explorer.id]: 7, [innovator.id]: 0 } });
  }));

  it("keeps the saved prices when an older builder saves a document without them", () => withFixtures(async f => {
    const { explorer } = await createTiers(f);
    const event = await f.createEvent({ ...paid, status: "draft", tier_prices: { [explorer.id]: 7 } });
    const older = Object.fromEntries(Object.entries({ ...defaultFormState, name: "Older builder", page_slug: event.slug, slug_edited: true, pricing_mode: "paid", pricing_amount: "10" }).filter(([key]) => key !== "tier_prices"));
    const saved = await f.supabase.rpc("save_event_working_document", {
      p_id: event.id, p_event_id: event.id, p_revision: event.working_revision, p_event_revision: event.revision, p_operation_id: randomUUID(),
      p_document: { version: 1, formState: older, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] } as never,
    });
    expect(saved.error).toBeNull();
    expect((await fetchEventById(f.supabase, event.id))?.tier_prices).toEqual({ [explorer.id]: 7 });
    expect((await fetchEventDraft(f.supabase, event.id))?.document.formState.tier_prices).toEqual({ [explorer.id]: "7" });
  }));
});
