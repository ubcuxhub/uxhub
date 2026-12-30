import { describe, expect, it } from "vitest";
import { clientAs, withFixtures } from "@/test/integration";
import { fetchEventById } from "@/lib/supabase-helpers/events";

const config = { configured_slug_edited: false, configured_marketing_mode: "external", configured_marketing_url: "https://devpost.com/design", configured_slug: "design", configured_pricing_mode: "paid", configured_price: 12.5, is_featured: true };

describe("form-first event configuration", () => {
  it("activates configured prices and URL atomically while preserving the external destination", () => withFixtures(async fixtures => {
    const event = await fixtures.createEvent({ marketing_url: "https://existing.example.com", regular_price: 20, member_price: 5, status: "draft" });
    const configured = { ...config, name: `Config ${fixtures.tag}`, configured_slug: `config-${fixtures.tag}` };
    const result = await fixtures.supabase.rpc("save_admin_event_builder", { p_event_id: event.id, p_event: configured, p_draft_id: null!, p_draft_revision: 0, p_slug: null!, p_expected_image_url: null!, p_expected_header_image_url: null!, p_check_in_sessions: [], p_application_questions: [], p_mentors: [], p_sponsors: [] });
    expect(result.error).toBeNull();
    expect(await fetchEventById(fixtures.supabase, event.id)).toMatchObject({ ...configured, regular_price: 12.5, member_price: 0, marketing_url: "https://existing.example.com", slug: configured.configured_slug, pricing_policy: "figma" });
  }));
  it("publishes and schedules configured Free/Paid events without temporary blockers", () => withFixtures(async fixtures => {
    for (const mode of ["free", "paid"]) {
      const event = await fixtures.createEvent({ configured_pricing_mode: mode, configured_price: mode === "free" ? 0 : 12.5, status: "draft", slug: `${mode}-${fixtures.tag}` });
      expect(event).toMatchObject({ pricing_policy: "figma", regular_price: mode === "free" ? 0 : 12.5, member_price: 0 });
      expect((await fixtures.supabase.from("events").update({ publish_at: "2099-01-01T00:00:00Z" }).eq("id", event.id)).error).toBeNull();
      expect((await fixtures.supabase.from("events").update({ status: "active", publish_at: null }).eq("id", event.id)).error).toBeNull();
    }
  }));
  it("reprices an event people joined, leaving their tickets and purchases as they were", () => withFixtures(async fixtures => {
    for (const kind of ["ticket", "completed", "pending", "offer"]) {
      const event = await fixtures.createEvent({ slug: `${kind}-${fixtures.tag}` });
      const user = await fixtures.createUser();
      const row = { event_id: event.id, user_id: user.id };
      const saved = kind === "ticket" ? await fixtures.supabase.from("event_tickets").insert(row).select().single()
        : kind === "offer" ? await fixtures.supabase.from("event_applications").insert({ ...row, status: "accepted", offer_expires_at: "2099-01-01T00:00:00Z" }).select().single()
        : await fixtures.supabase.from("purchases").insert({ ...row, amount_cents: 1000, currency: "CAD", status: kind, kind: "event_ticket", idempotency_key: `${kind}-${fixtures.tag}` }).select().single();
      if (saved.error) throw saved.error;
      for (const update of [{ regular_price: 99 }, { configured_pricing_mode: "paid", configured_price: 15 }, { configured_pricing_mode: "free", configured_price: 0 }]) {
        expect((await fixtures.supabase.from("events").update(update).eq("id", event.id)).error, kind).toBeNull();
      }
      expect(await fetchEventById(fixtures.supabase, event.id)).toMatchObject({ configured_pricing_mode: "free", regular_price: 0 });
      const table = kind === "ticket" ? "event_tickets" : kind === "offer" ? "event_applications" : "purchases";
      expect((await fixtures.supabase.from(table).select().eq("id", saved.data.id).single()).data, kind).toEqual(saved.data);
    }
  }));
  it("preserves a published URL permanently, including after returning to draft", () => withFixtures(async fixtures => {
    const event = await fixtures.createEvent({ status: "active" });
    expect(event.first_published_at).not.toBeNull();
    expect((await fixtures.supabase.from("events").update({ configured_slug: event.slug }).eq("id", event.id)).error).toBeNull();
    expect((await fixtures.supabase.from("events").update({ status: "draft", first_published_at: null }).eq("id", event.id)).error).toBeNull();
    for (const update of [{ configured_slug: "forged-url" }, { slug: "forged-identity" }]) expect((await fixtures.supabase.from("events").update(update).eq("id", event.id)).error?.message).toMatch(/locked after first publication/);
  }));
  it("reserves a shared URL namespace and rejects invalid destinations/amounts", () => withFixtures(async fixtures => {
    const first = await fixtures.createEvent({ configured_slug: `claimed-${fixtures.tag}` });
    const second = await fixtures.createEvent({ slug: `second-${fixtures.tag}` });
    for (const configured_slug of [first.slug!, first.configured_slug!, "admin", "../invalid"]) expect((await fixtures.supabase.from("events").update({ configured_slug }).eq("id", second.id)).error).not.toBeNull();
    for (const update of [{ configured_marketing_mode: "external", configured_marketing_url: null }, { configured_marketing_mode: "external", configured_marketing_url: "javascript:alert(1)" }, { configured_pricing_mode: "paid", configured_price: -1 }, { configured_pricing_mode: "paid", configured_price: 1.001 }]) expect((await fixtures.supabase.from("events").update(update).eq("id", second.id)).error).not.toBeNull();
    const races = await Promise.all([first, second].map(event => fixtures.supabase.from("events").update({ configured_slug: `race-${fixtures.tag}` }).eq("id", event.id)));
    expect(races.filter(result => result.error === null)).toHaveLength(1);
  }));
  it("lets concurrent configuration edits and ticket registration both succeed", () => withFixtures(async fixtures => {
    const event = await fixtures.createEvent();
    const user = await fixtures.createUser();
    const results = await Promise.all([
      fixtures.supabase.from("events").update({ configured_pricing_mode: "paid", configured_price: 15 }).eq("id", event.id),
      fixtures.supabase.from("event_tickets").insert({ event_id: event.id, user_id: user.id }),
    ]);
    expect(results.map(result => result.error)).toEqual([null, null]);
    expect((await fetchEventById(fixtures.supabase, event.id))?.configured_price).toBe(15);
  }));
  it("denies nonstaff configuration writes and the retired lock check", () => withFixtures(async fixtures => {
    const event = await fixtures.createEvent({ status: "active" });
    const member = await fixtures.createUser();
    // Kept for the previous deployment, which still calls it.
    const locked = (user: Parameters<typeof clientAs>[0]) => clientAs(user).rpc("admin_event_pricing_locked", { p_event_id: event.id });
    for (const user of [null, member]) {
      expect((await locked(user)).error).not.toBeNull();
      const write = await clientAs(user).from("events").update({ configured_price: 15, configured_pricing_mode: "paid" }).eq("id", event.id).select();
      expect(write.error !== null || write.data?.length === 0).toBe(true);
      expect((await fetchEventById(fixtures.supabase, event.id))?.configured_price).toBe(event.configured_price);
      expect((await clientAs(user).from("event_url_claims").select()).error).not.toBeNull();
    }
    for (const role_access of ["admin", "manager"] as const) {
      expect((await locked(await fixtures.createUser({ role_access }))).data).toBe(false);
    }
  }));
});
