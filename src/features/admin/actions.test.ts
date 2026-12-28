import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserInfoRow } from "@/lib/supabase/models";
import { defaultFormState } from "./components/event-form/event-form-schema";

vi.mock("server-only", () => ({}));

const guards = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  requireManager: vi.fn(),
}));
const adminServer = vi.hoisted(() => ({
  adminDeleteEventImageByUrl: vi.fn(),
  adminUpdateMembershipTermEndsAt: vi.fn(),
  adminUpdateMembershipTypeById: vi.fn(),
  adminUpdateUserInfoById: vi.fn(),
}));
const events = vi.hoisted(() => ({
  fetchEventById: vi.fn(),
  fetchEventSlugsByPrefix: vi.fn(),
}));
const eventImageIsReferenced = vi.hoisted(() => vi.fn());
const eventDrafts = vi.hoisted(() => ({ saveEventDraft: vi.fn(), fetchEventDraft: vi.fn() }));
vi.mock("@/lib/supabase-helpers/event-drafts", () => ({ eventImageIsReferenced, ...eventDrafts }));
const applications = vi.hoisted(() => ({
  decideEventApplication: vi.fn(),
  fetchEventApplicationById: vi.fn(),
}));
const applicationFiles = vi.hoisted(() => ({
  removeApplicationFiles: vi.fn(),
}));
const eventPeople = vi.hoisted(() => ({
  searchMentors: vi.fn(),
  searchSponsors: vi.fn(),
}));
const saveAdminProfile = vi.hoisted(() => vi.fn());
const fetchMembershipTypeById = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase-helpers/memberships", () => ({ fetchMembershipTypeById }));
const fetchActiveProfile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase-helpers/admin-user-profile", async (importOriginal) => ({ ...(await importOriginal<object>()), saveAdminProfile, fetchActiveProfile }));

const adminRpc = vi.hoisted(() => vi.fn());
const serverRpc = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/auth/guards", () => guards);
vi.mock("@/lib/supabase-helpers/admin-server", () => adminServer);
vi.mock("@/lib/supabase-helpers/events", () => events);
vi.mock("@/lib/supabase-helpers/event-applications", () => applications);
vi.mock("@/lib/supabase-helpers/application-files", () => applicationFiles);
vi.mock("@/lib/supabase-helpers/event-people", () => eventPeople);
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { rpc: adminRpc } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ rpc: serverRpc })),
}));

// The slug, date, and membership-tier validators are left real. Each action
// delegates its rejection decision to them, so mocking them would only prove
// the mock rejects what it was told to.
import {
  deleteAdminEventAction,
  discardUnusedEventImageAction,
  saveAdminEventAction,
  savePastEventResourcesAction,
  saveAdminEventDraftAction,
  setMembershipTermEndsAtAction,
  updateApplicationDecisionAction,
  saveManagerUserDetailsAction,
  updateMembershipTypeAction,
  updateUserRoleAction,
} from "./actions";

const manager = { id: "manager-1" } as UserInfoRow;
const admin = { id: "admin-1" } as UserInfoRow;

beforeEach(() => {
  vi.clearAllMocks();
  eventImageIsReferenced.mockResolvedValue(false);
  fetchMembershipTypeById.mockResolvedValue(null);
  guards.requireManager.mockResolvedValue(manager);
  guards.requireAdmin.mockResolvedValue(admin);
  adminServer.adminUpdateUserInfoById.mockResolvedValue(undefined);
  adminServer.adminDeleteEventImageByUrl.mockResolvedValue(undefined);
  events.fetchEventSlugsByPrefix.mockResolvedValue([]);
  adminRpc.mockResolvedValue({ data: { id: "event-1" }, error: null });
});


// ---------------------------------------------------------------------------
// The manager column allowlist
// ---------------------------------------------------------------------------

describe("saveManagerUserDetailsAction: the column allowlist", () => {
  beforeEach(() => {
    saveAdminProfile.mockResolvedValue({ id: "user-1" });
    serverRpc.mockResolvedValue({ data: null, error: null });
    fetchActiveProfile.mockResolvedValue({ id: "user-1" });
  });

  it.each([
    "role_access",
    "id",
    "auth_user_id",
    "membership_expires_at",
    "membership_pre_ordered_type_id",
    "square_customer_id",
    "created_at",
  ])("refuses to write the unlisted column %s", async (field) => {
    await expect(
      saveManagerUserDetailsAction("user-1", { [field]: "anything" }),
    ).resolves.toEqual({ ok: false, error: "This user field cannot be edited." });

    // This write goes through the service role, which bypasses RLS. The
    // allowlist is the only thing between a manager and a privilege
    // escalation, so nothing may reach the helper.
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it.each([
    "first_name",
    "last_name",
    "phone",
    "student_number",
    "faculty",
    "major",
    "membership_type_id",
  ])("writes the allowlisted column %s", async (field) => {
    await expect(saveManagerUserDetailsAction("user-1", { [field]: "value" })).resolves.toEqual({ ok: true, user: { id: "user-1" } });

    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { [field]: "value" },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/users", "layout");
  });

  it("refuses an email another account already uses", async () => {
    fetchActiveProfile.mockResolvedValue({ auth_user_id: null, email: "typo@exmaple.com" });
    serverRpc.mockResolvedValue({ data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "user_info_old_email_key"' } });

    await expect(saveManagerUserDetailsAction("user-1", { email: "taken@example.com" })).resolves.toEqual({ ok: false, error: "Another account already uses this email." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([["  604 555 0100 ", "604 555 0100"], ["  ", null], [null, null]])("stores the phone %j as %j", async (phone, stored) => {
    await saveManagerUserDetailsAction("user-1", { phone });

    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { phone: stored },
    });
  });

  it("refuses an overlong phone number", async () => {
    await expect(saveManagerUserDetailsAction("user-1", { phone: "1".repeat(41) })).resolves.toEqual({ ok: false, error: "Enter a valid phone number." });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it("refuses a save for a user whose account was deleted", async () => {
    serverRpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "No active profile with that id" } });

    await expect(saveManagerUserDetailsAction("user-1", { major: "Art" })).resolves.toEqual({ ok: false, error: "This user no longer exists. Reload the user directory." });
  });

  it("lets a database fault through as itself", async () => {
    const fault = { code: "57014", message: "canceling statement due to statement timeout" };
    serverRpc.mockResolvedValue({ data: null, error: fault });

    await expect(saveManagerUserDetailsAction("user-1", { major: "Art" })).rejects.toBe(fault);
  });

  it("maps the form's order_date onto the deprecated column", async () => {
    await saveManagerUserDetailsAction("user-1", { order_date: "2026-01-05" });

    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: {
      order_date_deprecated: "2026-01-05",
      },
    });
  });

  it("rejects a blank first name", async () => {
    await expect(saveManagerUserDetailsAction("user-1", { first_name: "   " })).resolves.toEqual({
      ok: false,
      error: "First name is required.",
    });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it.each(["   ", null])("clears the last name of a member with one name (%j)", async (lastName) => {
    await saveManagerUserDetailsAction("user-1", { last_name: lastName });
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { last_name: "" },
    });
  });

  it("trims a last name", async () => {
    await saveManagerUserDetailsAction("user-1", { last_name: "  Lovelace " });
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { last_name: "Lovelace" },
    });
  });

  it("rejects a name that is not a string", async () => {
    await expect(
      saveManagerUserDetailsAction("user-1", { first_name: 7 }),
    ).resolves.toEqual({ ok: false, error: "First name is required." });
    await expect(
      saveManagerUserDetailsAction("user-1", { last_name: 7 }),
    ).resolves.toEqual({ ok: false, error: "Invalid user field value." });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it.each(["6", "0", "first", ""])(
    "rejects the university year %s",
    async (year) => {
      await expect(
        saveManagerUserDetailsAction("user-1", { year }),
      ).resolves.toEqual({ ok: false, error: "Invalid university year." });
      expect(serverRpc).not.toHaveBeenCalled();
    },
  );

  it.each(["1", "2", "3", "4", "5+", null])("accepts the year %s", async (year) => {
    await saveManagerUserDetailsAction("user-1", { year });

    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { year },
    });
  });

  it("requires a user id", async () => {
    await expect(saveManagerUserDetailsAction("", { major: "Art" })).rejects.toThrow(
      "A user id is required.",
    );
    expect(serverRpc).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The role check
// ---------------------------------------------------------------------------

describe("updateUserRoleAction: the role check", () => {
  it.each(["basic", "admin", "manager"] as const)(
    "sets the role %s through the database function",
    async (role) => {
      serverRpc.mockResolvedValue({ data: role, error: null });

      await expect(updateUserRoleAction("user-1", role)).resolves.toEqual({ ok: true, role });

      expect(serverRpc).toHaveBeenCalledWith("set_user_role", {
        p_target_user_id: "user-1",
        p_role: role,
      });
      expect(revalidatePath).toHaveBeenCalledWith("/admin/users", "layout");
    },
  );

  it.each(["owner", "superuser", "service_role", "", "ADMIN"])(
    "rejects the role %s without calling the database",
    async (role) => {
      await expect(
        updateUserRoleAction("user-1", role as "basic"),
      ).rejects.toThrow("Invalid role.");
      expect(serverRpc).not.toHaveBeenCalled();
    },
  );

  it("requires a user id", async () => {
    await expect(updateUserRoleAction("", "admin")).rejects.toThrow(
      "A user id is required.",
    );
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it("surfaces a database error without revalidating", async () => {
    const failure = new Error("rls denied");
    serverRpc.mockResolvedValue({ data: null, error: failure });

    await expect(updateUserRoleAction("user-1", "admin")).rejects.toBe(failure);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns the last manager's demotion as a refusal the manager can read", async () => {
    serverRpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "The final manager cannot be demoted" } });

    await expect(updateUserRoleAction("user-1", "admin")).resolves.toEqual({
      ok: false,
      error: expect.stringMatching(/only manager/),
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("fails when the function returns no role", async () => {
    serverRpc.mockResolvedValue({ data: null, error: null });
    fetchActiveProfile.mockResolvedValue({ id: "user-1" });

    await expect(updateUserRoleAction("user-1", "admin")).rejects.toThrow(
      "The role update returned no role.",
    );
  });

  it("requires a manager", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    guards.requireManager.mockRejectedValue(redirect);

    await expect(updateUserRoleAction("user-1", "admin")).rejects.toBe(redirect);
    expect(serverRpc).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The image-discard check
// ---------------------------------------------------------------------------

describe("discardUnusedEventImageAction: the reference check", () => {
  it("leaves an image that an event still references", async () => {
    eventImageIsReferenced.mockResolvedValue(true);

    await discardUnusedEventImageAction("https://store/img.png");

    // This action takes a URL straight from the client, so the reference check
    // is the only thing stopping a caller deleting a live event's cover image.
    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
  });

  it("deletes an image no event references", async () => {
    eventImageIsReferenced.mockResolvedValue(false);

    await discardUnusedEventImageAction("https://store/orphan.png");

    expect(adminServer.adminDeleteEventImageByUrl).toHaveBeenCalledWith(
      "https://store/orphan.png",
    );
  });

  it("ignores an empty url without querying", async () => {
    await discardUnusedEventImageAction("");

    expect(eventImageIsReferenced).not.toHaveBeenCalled();
    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
  });

  it("swallows a storage failure", async () => {
    eventImageIsReferenced.mockResolvedValue(false);
    adminServer.adminDeleteEventImageByUrl.mockRejectedValue(
      new Error("storage down"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await expect(
      discardUnusedEventImageAction("https://store/orphan.png"),
    ).resolves.toBeUndefined();

    consoleError.mockRestore();
  });

  it("requires an admin", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    guards.requireAdmin.mockRejectedValue(redirect);

    await expect(
      discardUnusedEventImageAction("https://store/orphan.png"),
    ).rejects.toBe(redirect);
    expect(eventImageIsReferenced).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

const saveInput = {
  expectedRevision: 0,
  expectedImageUrl: null,
  event: { name: "Design Sprint", short_description: "Overview", description: "Long overview", slug: "design-sprint", starts_at: "2099-08-01T18:00:00Z", ends_at: "2099-08-01T19:00:00Z", max_capacity: 10 },
  checkInSessions: [],
  mentorIds: [],
  sponsorIds: [],
  applicationQuestions: [],
};

describe("saveAdminEventDraftAction", () => {
  it("returns a readable URL collision instead of throwing a production-masked server error", async () => {
    const document = { version: 1 as const, formState: defaultFormState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
    eventDrafts.fetchEventDraft.mockResolvedValue(null);
    eventDrafts.saveEventDraft.mockRejectedValueOnce({ message: "This page URL is already in use.", code: "P0001" });
    await expect(saveAdminEventDraftAction({ id: "draft-1", eventId: null, revision: 0, document })).resolves.toEqual({ error: "This page URL is already in use." });
  });
  it("refreshes the list layout when saving an incomplete working document", async () => {
    const document = { version: 1 as const, formState: defaultFormState, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [] };
    eventDrafts.fetchEventDraft.mockResolvedValue(null);
    eventDrafts.saveEventDraft.mockResolvedValue({ id: "draft-1", revision: 1, document });

    await expect(saveAdminEventDraftAction({ id: "draft-1", eventId: null, revision: 0, document }))
      .resolves.toEqual({ id: "draft-1", revision: 1, pageSlug: "", eventRevision: undefined });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/events", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/portal/events", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/events", "layout");
    expect(adminRpc).not.toHaveBeenCalled();
  });
});

describe("saveAdminEventAction", () => {
  it.each([true, false])("passes the saved agenda visibility %s to the atomic builder", async enabled => {
    await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, agenda_enabled: enabled } });
    expect(adminRpc.mock.calls[0][1].p_event.agenda_enabled).toBe(enabled);
  });

  it.each([null, "false", 0])("rejects forged agenda visibility %s before writing", async value => {
    const event = { ...saveInput.event, agenda_enabled: value } as unknown as Parameters<typeof saveAdminEventAction>[0]["event"];
    await expect(saveAdminEventAction({ ...saveInput, event })).resolves.toEqual({ error: "Schedule visibility must be on or off." });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("requires authorization before saving agenda visibility", async () => {
    const denied = new Error("Access denied");
    guards.requireAdmin.mockRejectedValueOnce(denied);
    await expect(saveAdminEventAction({ ...saveInput, event: { agenda_enabled: false } })).rejects.toBe(denied);
    expect(adminRpc).not.toHaveBeenCalled();
  });
  it.each(["2099-08-01T18:00:00.000Z", null])("saves the publish schedule %s", async (publish_at) => {
    await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, status: "draft", publish_at } });
    expect(adminRpc.mock.calls[0][1].p_event.publish_at).toBe(publish_at);
    // The list, and the overview (drawer and page) and builder beneath it.
    expect(revalidatePath).toHaveBeenCalledWith("/admin/events", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/events", "layout");
  });

  it.each(["invalid", "2027-08-01T18:00", ""])("rejects invalid publish timestamps: %s", async (publish_at) => {
    await expect(saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, status: "draft", publish_at } }))
      .resolves.toEqual({ error: "Publish date must be a valid timestamp with a timezone." });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("rejects scheduling an active event", async () => {
    await expect(saveAdminEventAction({
      ...saveInput,
      event: { ...saveInput.event, status: "active", publish_at: "2099-08-01T18:00:00Z" },
    })).resolves.toEqual({ error: "Only draft events can have a publish date." });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("rejects scheduling in the past", async () => {
    await expect(saveAdminEventAction({
      ...saveInput,
      event: { ...saveInput.event, status: "draft", publish_at: "2020-01-01T18:00:00Z" },
    })).resolves.toEqual({ error: "Publish date must be in the future." });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("generates a slug when creating and omits one when updating", async () => {
    await saveAdminEventAction(saveInput);
    expect(adminRpc.mock.calls[0][1]).toMatchObject({
      p_event_id: null,
      p_slug: "design-sprint",
    });

    adminRpc.mockClear();
    await saveAdminEventAction({ ...saveInput, eventId: "event-1" });
    expect(adminRpc.mock.calls[0][1]).toMatchObject({
      p_event_id: "event-1",
      p_slug: null,
    });
  });

  it("falls back to a usable slug when the name yields none", async () => {
    await saveAdminEventAction({ ...saveInput, event: { name: "!!!" } });

    expect(events.fetchEventSlugsByPrefix).toHaveBeenCalledWith(
      expect.anything(),
      "event",
    );
    expect(adminRpc.mock.calls[0][1].p_slug).toBeTruthy();
  });

  it("numbers an unedited page URL past every URL another event claims", async () => {
    events.fetchEventSlugsByPrefix.mockResolvedValue(["coffee-chat"]);
    await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, name: "Coffee Chat", configured_slug_edited: false, configured_slug: "coffee-chat" } });

    expect(events.fetchEventSlugsByPrefix).toHaveBeenCalledWith(expect.anything(), "coffee-chat", { exceptEventId: null });
    expect(adminRpc.mock.calls[0][1].p_event.configured_slug).toBe("coffee-chat-1");
    expect(adminRpc.mock.calls[0][1].p_slug).toBe("coffee-chat-1");
  });

  it("derives an unedited page URL from the name, not the value the client sent", async () => {
    await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, name: "Coffee Chat", configured_slug_edited: false, configured_slug: "forged" } });
    expect(adminRpc.mock.calls[0][1].p_event.configured_slug).toBe("coffee-chat");
  });

  it("keeps the unedited page URL an existing event already holds", async () => {
    events.fetchEventById.mockResolvedValueOnce({ id: "event-1", name: "Coffee Chat", configured_slug: "coffee-chat-1", first_published_at: null });
    events.fetchEventSlugsByPrefix.mockResolvedValue(["coffee-chat"]);
    await saveAdminEventAction({ ...saveInput, eventId: "event-1", event: { ...saveInput.event, name: "Coffee Chat", configured_slug_edited: false, configured_slug: "coffee-chat" } });

    expect(events.fetchEventSlugsByPrefix).toHaveBeenCalledWith(expect.anything(), "coffee-chat", { exceptEventId: "event-1" });
    expect(adminRpc.mock.calls[0][1].p_event.configured_slug).toBe("coffee-chat-1");
  });

  it("leaves a published event's locked page URL to the database", async () => {
    events.fetchEventById.mockResolvedValueOnce({ id: "event-1", name: "Coffee Chat", configured_slug: "coffee-chat", first_published_at: "2026-01-01T00:00:00Z" });
    await saveAdminEventAction({ ...saveInput, eventId: "event-1", event: { ...saveInput.event, name: "Renamed", configured_slug_edited: false, configured_slug: "coffee-chat" } });

    expect(events.fetchEventSlugsByPrefix).not.toHaveBeenCalled();
    expect(adminRpc.mock.calls[0][1].p_event.configured_slug).toBe("coffee-chat");
  });

  it("sends an edited page URL as typed, so a taken one is refused", async () => {
    adminRpc.mockResolvedValue({ data: null, error: { message: "This page URL is already in use.", code: "P0001" } });
    await expect(saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, name: "Coffee Chat", configured_slug_edited: true, configured_slug: "coffee-chat" } }))
      .resolves.toEqual({ error: "This page URL is already in use." });
    expect(adminRpc.mock.calls[0][1].p_event.configured_slug).toBe("coffee-chat");
  });

  it("forwards the cover image the form loaded with as the precondition", async () => {
    await saveAdminEventAction({
      ...saveInput,
      eventId: "event-1",
      expectedImageUrl: "https://store/old.png",
    });

    expect(adminRpc.mock.calls[0][1]).toMatchObject({
      p_expected_image_url: "https://store/old.png",
    });
  });

  it("translates the image-conflict sentinel into a readable message", async () => {
    adminRpc.mockResolvedValue({
      data: null,
      error: new Error("raised EVENT_IMAGE_CONFLICT for event"),
    });

    await expect(
      saveAdminEventAction({ ...saveInput, eventId: "event-1" }),
    ).resolves.toEqual({ error: expect.stringMatching(/cover image was changed somewhere else/) });
  });

  it("returns the session and question ids the save gave, in the order sent", async () => {
    adminRpc.mockResolvedValue({
      data: {
        id: "event-1",
        check_in_session_ids: ["s-1"],
        question_ids: ["q-1", "q-2"],
        removed_files: [],
      },
      error: null,
    });

    await expect(
      saveAdminEventAction({ ...saveInput, eventId: "event-1" }),
    ).resolves.toEqual({
      id: "event-1",
      checkInSessionIds: ["s-1"],
      questionIds: ["q-1", "q-2"],
    });
    expect(applicationFiles.removeApplicationFiles).not.toHaveBeenCalled();
  });

  it("returns a refused question change as a message for the admin", async () => {
    const message =
      '"Why?" has answers on submitted applications, so it cannot be removed.';
    adminRpc.mockResolvedValue({
      data: null,
      error: { message, hint: "APPLICATION_QUESTIONS_CONFLICT" },
    });

    await expect(
      saveAdminEventAction({ ...saveInput, eventId: "event-1" }),
    ).resolves.toEqual({ error: message });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns a refused check-in session change as a message for the admin", async () => {
    const message =
      'Attendees have already checked in to "Doors", so it cannot be removed.';
    adminRpc.mockResolvedValue({
      data: null,
      error: { message, hint: "CHECK_IN_SESSIONS_CONFLICT" },
    });

    await expect(
      saveAdminEventAction({ ...saveInput, eventId: "event-1" }),
    ).resolves.toEqual({ error: message });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("removes the files of removed questions, and keeps the save if that fails", async () => {
    adminRpc.mockResolvedValue({
      data: { id: "event-1", question_ids: [], removed_files: ["u/a/q/cv.pdf"] },
      error: null,
    });
    applicationFiles.removeApplicationFiles.mockRejectedValue(
      new Error("storage down"),
    );
    const consoleLog = vi
      .spyOn(console, "log")
      .mockImplementation(() => undefined);

    await expect(
      saveAdminEventAction({ ...saveInput, eventId: "event-1" }),
    ).resolves.toEqual({ id: "event-1", checkInSessionIds: [], questionIds: [] });
    expect(applicationFiles.removeApplicationFiles).toHaveBeenCalledWith(
      expect.anything(),
      ["u/a/q/cv.pdf"],
    );

    consoleLog.mockRestore();
  });

  it("passes through an unrelated database error", async () => {
    const failure = new Error("null value in column");
    adminRpc.mockResolvedValue({ data: null, error: failure });

    await expect(saveAdminEventAction(saveInput)).rejects.toBe(failure);
  });

  it("fails when the save returns no id", async () => {
    adminRpc.mockResolvedValue({ data: null, error: null });

    await expect(saveAdminEventAction(saveInput)).rejects.toThrow(
      "The event save returned no event id.",
    );
  });

  it("discards the replaced cover image once the update lands", async () => {
    await saveAdminEventAction({
      ...saveInput,
      eventId: "event-1",
      expectedImageUrl: "https://store/old.png",
      event: { name: "Design Sprint", image_url: "https://store/new.png" },
    });

    expect(adminServer.adminDeleteEventImageByUrl).toHaveBeenCalledWith(
      "https://store/old.png",
    );
  });

  it("sends draft and header preconditions while retaining child IDs and cleanup", async () => {
    adminRpc.mockResolvedValue({
      data: {
        id: "event-1",
        check_in_session_ids: ["s-1"],
        question_ids: ["q-1"],
        removed_files: ["u/a/q/cv.pdf"],
      },
      error: null,
    });
    applicationFiles.removeApplicationFiles.mockResolvedValue(undefined);

    const result = await saveAdminEventAction({
      ...saveInput,
      eventId: "event-1",
      draftId: "draft-1",
      draftRevision: 3,
      expectedHeaderImageUrl: "https://store/old-header.png",
      event: { name: "Design Sprint", header_image_url: "https://store/new-header.png" },
    });

    expect(adminRpc).toHaveBeenCalledWith("save_admin_event_builder", expect.objectContaining({
      p_draft_id: "draft-1",
      p_draft_revision: 3,
      p_expected_header_image_url: "https://store/old-header.png",
    }));
    expect(result).toEqual({ id: "event-1", checkInSessionIds: ["s-1"], questionIds: ["q-1"] });
    expect(adminServer.adminDeleteEventImageByUrl).toHaveBeenCalledWith("https://store/old-header.png");
    expect(applicationFiles.removeApplicationFiles).toHaveBeenCalledWith(expect.anything(), ["u/a/q/cv.pdf"]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/events", "layout");
  });

  it.each([{}, { header_image_url: "https://store/same-header.png" }])(
    "keeps an omitted or unchanged header image: %j",
    async (event) => {
      await saveAdminEventAction({
        ...saveInput,
        eventId: "event-1",
        expectedHeaderImageUrl: "https://store/same-header.png",
        event,
      });
      expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
    },
  );

  it("keeps the cover image when it did not change", async () => {
    await saveAdminEventAction({
      ...saveInput,
      eventId: "event-1",
      expectedImageUrl: "https://store/same.png",
      event: { name: "Design Sprint", image_url: "https://store/same.png" },
    });

    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
  });

  it("discards nothing when creating", async () => {
    await saveAdminEventAction({
      ...saveInput,
      expectedImageUrl: "https://store/old.png",
    });

    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
  });

  it("keeps the saved event when discarding the old image fails", async () => {
    adminServer.adminDeleteEventImageByUrl.mockRejectedValue(
      new Error("storage down"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    // A leaked storage object is cheaper than failing a save that already
    // committed, so the cleanup failure stays swallowed.
    await expect(
      saveAdminEventAction({
        ...saveInput,
        eventId: "event-1",
        expectedImageUrl: "https://store/old.png",
        event: { name: "Design Sprint", image_url: "https://store/new.png" },
      }),
    ).resolves.toEqual({ id: "event-1", checkInSessionIds: [], questionIds: [] });

    consoleError.mockRestore();
  });

  it("requires an admin before touching the database", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    guards.requireAdmin.mockRejectedValue(redirect);

    await expect(saveAdminEventAction(saveInput)).rejects.toBe(redirect);
    expect(adminRpc).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

describe("deleteAdminEventAction", () => {
  it("deletes the event with its receipt, then the images and files it returns", async () => {
    adminRpc.mockResolvedValue({ data: { images: ["https://store/cover.png"], files: ["u/a/q/cv.pdf"] }, error: null });

    await deleteAdminEventAction("event-1", "operation-1");

    expect(adminRpc).toHaveBeenCalledWith("delete_admin_event_safely", {
      p_event_id: "event-1",
      p_operation_id: "operation-1",
    });
    expect(adminServer.adminDeleteEventImageByUrl).toHaveBeenCalledWith(
      "https://store/cover.png",
    );
    expect(applicationFiles.removeApplicationFiles).toHaveBeenCalledWith(expect.anything(), ["u/a/q/cv.pdf"]);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/events", "layout");
  });

  it("keeps the images when the delete fails", async () => {
    const failure = new Error("foreign key violation");
    adminRpc.mockResolvedValue({ data: null, error: failure });

    await expect(deleteAdminEventAction("event-1", "operation-1")).rejects.toBe(failure);
    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns the database's refusal when members or live purchases protect the event", async () => {
    adminRpc.mockResolvedValue({ data: null, error: { message: "refused", hint: "EVENT_DELETE_PROTECTED" } });

    await expect(deleteAdminEventAction("event-1", "operation-1")).resolves.toEqual({
      error: expect.stringMatching(/can’t be deleted/),
    });
    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("copes with an event that had no images or files", async () => {
    adminRpc.mockResolvedValue({ data: null, error: null });

    await expect(deleteAdminEventAction("event-1", "operation-1")).resolves.toBeUndefined();
    expect(adminServer.adminDeleteEventImageByUrl).not.toHaveBeenCalled();
  });

  it("requires an admin", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    guards.requireAdmin.mockRejectedValue(redirect);

    await expect(deleteAdminEventAction("event-1", "operation-1")).rejects.toBe(redirect);
    expect(adminRpc).not.toHaveBeenCalled();
  });
});


// ---------------------------------------------------------------------------
// The rest of the file, so a rejection anywhere in it stops short of a write
// ---------------------------------------------------------------------------

describe("updateApplicationDecisionAction", () => {
  const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const seats = { tickets: 9, heldOffers: 1, capacity: 10 };
  const decided = (overrides: object = {}) => ({
    ok: true,
    applicationId: "application-1",
    eventId: "event-1",
    userId: "user-1",
    previousStatus: "submitted",
    status: "accepted",
    offerExpiresAt: null,
    decisionsReleaseAt: null,
    seats,
    overCapacity: false,
    ...overrides,
  });

  beforeEach(() => {
    applications.decideEventApplication.mockResolvedValue(decided());
    applications.fetchEventApplicationById.mockImplementation(
      async (_client: unknown, id: string) => ({ id, status: "accepted" }),
    );
  });

  it("refuses to report a draft as decided", async () => {
    applications.fetchEventApplicationById.mockResolvedValue({
      id: "application-1",
      status: "draft",
    });

    await expect(
      updateApplicationDecisionAction("application-1", "reject", null),
    ).rejects.toThrow("The decided application could not be read back.");
  });

  it("accepts with the offer deadline, through the decision function", async () => {
    const deadline = tomorrow();
    const result = await updateApplicationDecisionAction("application-1", "accept", deadline);

    expect(applications.decideEventApplication).toHaveBeenCalledWith(expect.anything(), {
      applicationId: "application-1",
      decision: "accept",
      offerExpiresAt: deadline,
      allowOverCapacity: false,
    });
    expect(result).toEqual({
      ok: true,
      application: { id: "application-1", status: "accepted" },
      overCapacity: false,
    });
  });

  it.each(["waitlist", "reject"] as const)("%s clears any deadline", async (decision) => {
    await updateApplicationDecisionAction("application-1", decision, tomorrow());

    expect(applications.decideEventApplication).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ decision, offerExpiresAt: null }),
    );
  });

  it("returns OVER_CAPACITY with the seat counts, and accepts anyway on request", async () => {
    applications.decideEventApplication.mockResolvedValueOnce(
      decided({ ok: false, reason: "OVER_CAPACITY", status: "submitted" }),
    );
    const refused = await updateApplicationDecisionAction("application-1", "accept", tomorrow());
    expect(refused).toEqual({ ok: false, reason: "OVER_CAPACITY", error: "The event is full.", seats });
    expect(applications.fetchEventApplicationById).not.toHaveBeenCalled();

    applications.decideEventApplication.mockResolvedValueOnce(decided({ overCapacity: true }));
    const forced = await updateApplicationDecisionAction("application-1", "accept", tomorrow(), {
      allowOverCapacity: true,
    });
    expect(applications.decideEventApplication).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ allowOverCapacity: true }),
    );
    expect(forced).toMatchObject({ ok: true, overCapacity: true });
  });

  it("explains a deadline before the release", async () => {
    const release = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    applications.decideEventApplication.mockResolvedValueOnce(
      decided({ ok: false, reason: "DEADLINE_TOO_EARLY", decisionsReleaseAt: release }),
    );
    const result = await updateApplicationDecisionAction("application-1", "accept", tomorrow());
    expect(result).toMatchObject({ ok: false, reason: "DEADLINE_TOO_EARLY" });
    expect(!result.ok && result.error).toMatch(/^Pick a deadline after decisions are released/);
  });

  it("refuses to accept without a future deadline", async () => {
    await expect(
      updateApplicationDecisionAction("application-1", "accept", null),
    ).rejects.toThrow("Accepting an application needs an offer deadline.");
    await expect(
      updateApplicationDecisionAction(
        "application-1",
        "accept",
        new Date(Date.now() - 1000).toISOString(),
      ),
    ).rejects.toThrow("The offer deadline must be in the future.");
    expect(applications.decideEventApplication).not.toHaveBeenCalled();
  });

  it("rejects a decision outside the known set", async () => {
    await expect(
      updateApplicationDecisionAction("application-1", "approve" as "accept", null),
    ).rejects.toThrow("Invalid application decision.");
    expect(applications.decideEventApplication).not.toHaveBeenCalled();
  });
});

describe("setMembershipTermEndsAtAction", () => {
  it.each(["2026-1-05", "05-01-2026", "next friday", "2026-01-05T10:00"])(
    "rejects the malformed date %s",
    async (date) => {
      await expect(setMembershipTermEndsAtAction(date)).rejects.toThrow(
        "Enter a valid date.",
      );
      expect(adminServer.adminUpdateMembershipTermEndsAt).not.toHaveBeenCalled();
    },
  );

  it("stores the end of the chosen day in Pacific time", async () => {
    const stored = await setMembershipTermEndsAtAction("2026-04-30");

    expect(adminServer.adminUpdateMembershipTermEndsAt).toHaveBeenCalledWith(
      stored,
      manager.id,
    );
    // The stored instant is UTC, so it lands on May 1 there; read back in
    // Vancouver it has to still be the end of April 30, or a member loses the
    // afternoon they were told they had.
    expect(
      new Date(stored as string).toLocaleString("sv-SE", {
        timeZone: "America/Vancouver",
      }),
    ).toBe("2026-04-30 23:59:59");
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("clears the ceiling when given null", async () => {
    await expect(setMembershipTermEndsAtAction(null)).resolves.toBeNull();

    expect(adminServer.adminUpdateMembershipTermEndsAt).toHaveBeenCalledWith(
      null,
      manager.id,
    );
  });
});

describe("updateMembershipTypeAction", () => {
  const tier = { active: true, description: "Full year access", price: 15 };

  beforeEach(() => {
    adminServer.adminUpdateMembershipTypeById.mockResolvedValue([tier]);
  });

  it("writes only the three editable columns", async () => {
    await updateMembershipTypeAction("tier-1", {
      ...tier,
      // Renaming breaks printed receipts and live checkout URLs, and emptying
      // the audience makes a tier unpurchasable, so these are dropped rather
      // than forwarded.
      name: "Renamed",
      slug: "renamed",
      eligible_user_types: [],
    } as never);

    expect(adminServer.adminUpdateMembershipTypeById).toHaveBeenCalledWith(
      "tier-1",
      { active: true, description: "Full year access", price: 15 },
    );
  });

  it("trims the description before validating and writing", async () => {
    await updateMembershipTypeAction("tier-1", {
      ...tier,
      description: "  Full year access  ",
    } as never);

    expect(adminServer.adminUpdateMembershipTypeById).toHaveBeenCalledWith(
      "tier-1",
      expect.objectContaining({ description: "Full year access" }),
    );
  });

  it("requires a tier id", async () => {
    await expect(updateMembershipTypeAction("", tier as never)).resolves.toEqual({
      ok: false,
      error: "Membership tier not found.",
    });
    expect(adminServer.adminUpdateMembershipTypeById).not.toHaveBeenCalled();
  });

  it("returns a tier the server-side check refuses, writing nothing", async () => {
    await expect(updateMembershipTypeAction("tier-1", { ...tier, description: "" } as never)).resolves.toMatchObject({ ok: false });
    expect(adminServer.adminUpdateMembershipTypeById).not.toHaveBeenCalled();
  });

  it("fails when the tier no longer exists", async () => {
    adminServer.adminUpdateMembershipTypeById.mockResolvedValue([]);

    await expect(
      updateMembershipTypeAction("tier-1", tier as never),
    ).resolves.toEqual({ ok: false, error: "Membership tier not found." });
  });

  it("returns the price as a number", async () => {
    adminServer.adminUpdateMembershipTypeById.mockResolvedValue([
      { ...tier, price: "15.00" },
    ]);

    await expect(
      updateMembershipTypeAction("tier-1", tier as never),
    ).resolves.toEqual({
      ok: true,
      tier: { active: true, description: "Full year access", price: 15 },
    });
  });
});


describe("saveManagerUserDetailsAction", () => {
  it("validates and saves all profile fields in one update", async () => {
    fetchActiveProfile.mockResolvedValue({ id: "user-1", first_name: "Jamie" });
    const saved = await saveManagerUserDetailsAction("user-1", { first_name: " Jamie ", newsletter: false, birth_date: "2000-02-29", interests: [" Design ", "design"], order_date: "2026-01-01" });
    expect(guards.requireManager).toHaveBeenCalledOnce();
    expect(serverRpc).toHaveBeenCalledOnce();
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { first_name: "Jamie", newsletter: false, birth_date: "2000-02-29", interests: ["Design"], order_date_deprecated: "2026-01-01" },
    });
    expect(saved).toEqual({ ok: true, user: { id: "user-1", first_name: "Jamie" } });
  });

  it.each([
    { first_name: "Jamie", birth_date: "2999-01-01" },
    { first_name: "Jamie", role_access: "manager" },
    { first_name: "Jamie", student_verified_at: "2026-01-01" },
    { first_name: "Jamie", profile_photo_path: "somewhere" },
    { first_name: "Jamie", newsletter: "false" },
    { first_name: "Jamie", interests: [""] },
    { first_name: "Jamie", year: "6" },
  ])("rejects the entire patch before writing if any field is invalid: %j", async (patch) => {
    await expect(saveManagerUserDetailsAction("user-1", patch)).resolves.toMatchObject({ ok: false });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it.each(["ubcStudent", "faculty", null])("rejects school changes for %s accounts before saving any fields", async (user_type) => {
    fetchActiveProfile.mockResolvedValue({ user_type, membership_type_id: "ubc-tier", school_institution: null });
    await expect(saveManagerUserDetailsAction("user-1", { first_name: "Jamie", school_institution: "Another school" })).resolves.toEqual({ ok: false, error: "School can only be changed for Non-UBC members." });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it.each([[" Emily Carr ", "Emily Carr"], ["", null], [null, null]])("saves a Non-UBC institution with value %j", async (value, expected) => {
    fetchActiveProfile.mockResolvedValue({ user_type: "ubcStudent", membership_type_id: "non-ubc", school_institution: "Old school" });
    fetchMembershipTypeById.mockResolvedValue({ name: "nonUbc" });
    saveAdminProfile.mockResolvedValue({ id: "user-1", school_institution: expected });
    await saveManagerUserDetailsAction("user-1", { school_institution: value });
    expect(fetchActiveProfile).toHaveBeenCalledWith(expect.anything(), "user-1");
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { school_institution: expected },
    });
  });

  it("allows a school change alongside a switch to Non-UBC membership", async () => {
    fetchActiveProfile.mockResolvedValue({ user_type: "ubcStudent", membership_type_id: "ubc-tier", school_institution: null });
    fetchMembershipTypeById.mockResolvedValue({ name: "nonUbc" });
    await saveManagerUserDetailsAction("user-1", { school_institution: "SFU", membership_type_id: "non-ubc" });
    expect(fetchMembershipTypeById).toHaveBeenCalledWith(expect.anything(), "non-ubc");
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { school_institution: "SFU", membership_type_id: "non-ubc" },
    });
  });

  it.each([null, "ubc-tier"])("rejects changed schools when the resulting membership is %s", async (membership_type_id) => {
    fetchActiveProfile.mockResolvedValue({ user_type: "nonUbc", membership_type_id: "non-ubc", school_institution: "Old school" });
    fetchMembershipTypeById.mockResolvedValue({ name: "explorer" });
    await expect(saveManagerUserDetailsAction("user-1", { membership_type_id, school_institution: "SFU" })).resolves.toEqual({ ok: false, error: "School can only be changed for Non-UBC members." });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it("omits an unchanged school before checking membership permissions", async () => {
    fetchActiveProfile.mockResolvedValue({ membership_type_id: "ubc-tier", school_institution: null });
    await saveManagerUserDetailsAction("user-1", { first_name: "Jamie", school_institution: "" });
    expect(fetchMembershipTypeById).not.toHaveBeenCalled();
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { first_name: "Jamie" },
    });
  });

  it("normalizes a corrected email on a profile nobody signs in to yet", async () => {
    fetchActiveProfile.mockResolvedValue({ auth_user_id: null, email: "typo@exmaple.com" });
    await saveManagerUserDetailsAction("user-1", { email: "  Member@Example.com " });
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { email: "member@example.com" },
    });
  });

  it.each([
    [{ auth_user_id: "auth-1", email: "member@example.com" }, "someone@example.com", "signs in with this email"],
    [{ auth_user_id: null, email: "member@example.com" }, "not an email", "valid email"],
    [{ auth_user_id: null, email: "member@example.com" }, 42, "valid email"],
  ])("refuses an email change on %j to %j", async (profile, email, message) => {
    fetchActiveProfile.mockResolvedValue(profile);
    await expect(saveManagerUserDetailsAction("user-1", { first_name: "Jamie", email })).resolves.toEqual({ ok: false, error: expect.stringMatching(message) });
    expect(serverRpc).not.toHaveBeenCalled();
  });

  it("ignores an unchanged sign-in email", async () => {
    fetchActiveProfile.mockResolvedValue({ auth_user_id: "auth-1", email: "member@example.com" });
    await saveManagerUserDetailsAction("user-1", { first_name: "Jamie", email: "Member@example.com" });
    expect(serverRpc).toHaveBeenCalledWith("admin_update_user_info", {
      p_user_id: "user-1",
      p_patch: { first_name: "Jamie" },
    });
  });

  it("requires manager access before any write", async () => {
    guards.requireManager.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(saveManagerUserDetailsAction("user-1", { first_name: "Jamie" })).rejects.toThrow("Forbidden");
    expect(serverRpc).not.toHaveBeenCalled();
  });
});


describe("overview write validation", () => {
  it.each([{ short_description: "x".repeat(121) }, { description: "x".repeat(3001) }])("enforces the same limits on the server", fields => expect(saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, ...fields } })).resolves.toEqual({ error: expect.stringMatching(/character limit/) }));
  it("rejects unsafe rich links before persistence", async () => {
    await expect(saveAdminEventAction({ ...saveInput, event: { description: "Link", description_rich: [{ type: "paragraph", spans: [{ text: "Link", href: "javascript:alert(1)" }] }] } })).resolves.toEqual({ error: expect.stringMatching(/formatting/) });
    expect(adminRpc).not.toHaveBeenCalled();
  });
});


describe("event configuration server validation", () => {
  it.each([
    { configured_slug: "admin" },
    { configured_marketing_mode: "external", configured_marketing_url: "javascript:alert(1)" },
    { configured_marketing_mode: "external", configured_marketing_url: null },
    { configured_pricing_mode: "paid", configured_price: -1 },
    { configured_pricing_mode: "paid", configured_price: 1.001 },
  ])("rejects invalid configuration before the mutation: %j", async fields => {
    await expect(saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, ...fields } })).resolves.toEqual({ error: expect.any(String) });
    expect(adminRpc).not.toHaveBeenCalled();
  });
  it("normalizes international external hostnames without changing the effective destination", async () => {
    await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, configured_marketing_mode: "external", configured_marketing_url: "https://例子.com/event" } });
    expect(adminRpc).toHaveBeenCalledWith("save_admin_event_builder", expect.objectContaining({ p_event: expect.objectContaining({ configured_marketing_url: "https://xn--fsqu00a.com/event" }) }));
  });
  it.each(["This page URL is already in use.", "Pricing is locked because registrations or payments exist.", "The page URL is locked after first publication."])("returns a useful configuration rejection: %s", async message => {
    adminRpc.mockResolvedValueOnce({ data: null, error: { message, code: "P0001" } });
    await expect(saveAdminEventAction(saveInput)).resolves.toEqual({ error: message });
  });
});


describe("team settings action boundary", () => {
  it.each([{ min_team_size: 0 }, { max_team_size: 1.5 }, { min_team_size: 5, max_team_size: 4 }, { team_deadline: "2026-11-16T10:00" }])("rejects invalid input before the RPC: %j", async fields => {
    const result = await saveAdminEventAction({ ...saveInput, event: { ...saveInput.event, ...fields } });
    expect(result).toHaveProperty("error");
    expect(adminRpc).not.toHaveBeenCalled();
  });
  it("returns a settings conflict without claiming the save succeeded", async () => {
    adminRpc.mockResolvedValue({ data: null, error: { hint: "EVENT_SETTINGS_CONFLICT", message: "Teams cannot be turned off because teams already exist." } });
    expect(await saveAdminEventAction({ ...saveInput, eventId: "event-1", event: { teams_enabled: false } })).toEqual({ error: "Teams cannot be turned off because teams already exist." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
  it("requires staff authorization before team settings writes", async () => {
    guards.requireAdmin.mockRejectedValue(new Error("Staff access required"));
    await expect(saveAdminEventAction({ ...saveInput, event: { teams_enabled: true } })).rejects.toThrow("Staff access required");
    expect(adminRpc).not.toHaveBeenCalled();
  });
});

it("refuses an existing-event update without a revision before touching the database", async () => {
  expect(await saveAdminEventAction({ ...saveInput, eventId: "event-1", expectedRevision: undefined })).toEqual({ error: "Reload this event before updating; its saved revision is missing." });
  expect(adminRpc).not.toHaveBeenCalled();
});

it("refuses to drop saved unfinished sections by omitting them from a complete save", async () => {
  const { defaultFormState } = await import("./components/event-form/event-form-schema");
  eventDrafts.fetchEventDraft.mockResolvedValueOnce({ document: { formState: { ...defaultFormState, content: {revision:0,sections:[],links:[]} } } });
  expect(await saveAdminEventAction({...saveInput,eventId:"event-1"})).toEqual({error:"Reload saved people and resources before publishing."});
  expect(adminRpc).not.toHaveBeenCalled();
});

describe("protected staff schedule server actions", () => {
  const input = { eventId: "event-1", revision: 1, operationId: "operation-1", content: { revision: 1, resources_version: 2 as const, sections: [], links: [{ id: crypto.randomUUID(), type: "volunteer_schedule" as const, visibility: "staff" as const, label: "Volunteers", url: "https://example.test/private-schedule" }] } };
  it("checks authorization before historical resource validation or service-role mutation", async () => {
    const denied = new Error("denied"); guards.requireAdmin.mockRejectedValueOnce(denied);
    await expect(savePastEventResourcesAction(input)).rejects.toBe(denied);
    expect(adminRpc).not.toHaveBeenCalled();
  });
  it("rejects unsafe HTTPS values before invoking the historical RPC", async () => {
    expect(await savePastEventResourcesAction({ ...input, content: { ...input.content, links: [{ ...input.content.links[0], url: "http://example.test" }] } })).toEqual({ error: expect.stringContaining("HTTPS") });
    expect(adminRpc).not.toHaveBeenCalled();
  });
  it("includes the protected resource in authorized historical saves", async () => {
    await savePastEventResourcesAction(input);
    expect(adminRpc).toHaveBeenCalledWith("save_past_event_resources", { p_event_id: input.eventId, p_revision: input.revision, p_operation_id: input.operationId, p_links: input.content.links, p_resources_version: 2 });
  });
});
