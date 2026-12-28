import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as exportApplicants } from "./events/[eventId]/applicants/export/route";
import { POST as exportEvents } from "./events/export/route";
import { POST as exportUsers } from "./users/export/route";

const mocks = vi.hoisted(() => ({
  current: vi.fn(), client: vi.fn(), error: vi.fn(), users: vi.fn(), events: vi.fn(), applicants: vi.fn(), event: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/current-user", () => ({ loadCurrentUser: mocks.current }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/supabase-helpers/user-export", () => ({ fetchUserExport: mocks.users }));
vi.mock("@/lib/supabase-helpers/admin-events", () => ({ fetchEventExport: mocks.events }));
vi.mock("@/lib/supabase-helpers/applicant-export", () => ({ fetchApplicantExport: mocks.applicants }));
vi.mock("@/lib/supabase-helpers/events", () => ({ fetchEventById: mocks.event }));
vi.mock("@/lib/log", () => ({ log: { error: mocks.error }, errorFields: () => ({ errorType: "Error" }) }));

const eventId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const post = (body: string) => new Request("http://localhost/export", { method: "POST", body });
const applicantsOf = (id: string) => (request: Request) => exportApplicants(request, { params: Promise.resolve({ eventId: id }) });

const routes = [
  { name: "users", send: exportUsers, fetch: mocks.users, args: [[b, a]], file: "uxhub-users-2026-12-27.csv", failure: "admin.user_export_failed" },
  { name: "events", send: exportEvents, fetch: mocks.events, args: [[b, a]], file: "uxhub-events-2026-12-27.csv", failure: "admin.event_export_failed" },
  { name: "applicants", send: applicantsOf(eventId), fetch: mocks.applicants, args: [eventId, [b, a]], file: "uxathon-2026-applicants-2026-12-27.csv", failure: "admin.applicant_export_failed" },
];

beforeEach(() => {
  vi.clearAllMocks();
  // Still December 27 in Vancouver.
  vi.useFakeTimers({ now: new Date("2026-12-28T05:00:00Z"), toFake: ["Date"] });
  mocks.current.mockResolvedValue({ status: "authenticated", user: { role_access: "admin" } });
  mocks.client.mockResolvedValue("viewer-client");
  mocks.users.mockResolvedValue([]);
  mocks.events.mockResolvedValue([]);
  mocks.applicants.mockResolvedValue({ applicants: [], questions: [] });
  mocks.event.mockResolvedValue({ id: eventId, slug: "uxathon-2026", name: "UXathon" });
});
afterEach(() => { vi.useRealTimers(); });

describe.each(routes)("$name export endpoint", ({ send, fetch, args, file, failure }) => {
  it.each(["admin", "manager"])("sends %s a private CSV of the ids posted, read as themself", async (role_access) => {
    mocks.current.mockResolvedValue({ status: "authenticated", user: { role_access } });
    const response = await send(post(JSON.stringify({ ids: [b, a, b] })));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="${file}"`);
    expect(await response.text()).toContain('"Name"');
    expect(fetch).toHaveBeenCalledWith("viewer-client", ...args);
  });
  it.each([
    [{ status: "unauthenticated" }, 401],
    [{ status: "needs_profile" }, 401],
    [{ status: "error" }, 503],
    [{ status: "authenticated", user: { role_access: "basic" } }, 403],
  ])("denies direct unauthorized requests", async (current, status) => {
    mocks.current.mockResolvedValue(current);
    const response = await send(post(JSON.stringify({ ids: [a] })));
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it.each(["", "not json", "{}", '{"ids":[]}', '{"ids":["../../bad"]}'])("rejects the body %j before reading anything", async (body) => {
    const response = await send(post(body));
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it("reports failures without exposing row data, and a later attempt succeeds", async () => {
    fetch.mockRejectedValueOnce(new Error("private email and row data"));
    const response = await send(post(JSON.stringify({ ids: [a] })));
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).not.toContain("private email");
    expect(mocks.error).toHaveBeenCalledWith(failure, { errorType: "Error" });
    expect((await send(post(JSON.stringify({ ids: [a] })))).status).toBe(200);
  });
});

describe("applicants export event", () => {
  it.each(["not-a-uuid", eventId])("answers 404 for an unknown event (%s)", async (id) => {
    mocks.event.mockResolvedValue(null);
    const response = await applicantsOf(id)(post(JSON.stringify({ ids: [a] })));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.applicants).not.toHaveBeenCalled();
  });
});
