import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientAs, withFixtures, type Fixtures } from "@/test/integration";
import { fetchApplicantExport } from "./applicant-export";

async function addQuestions(f: Fixtures, eventId: string, count: number) {
  const { data, error } = await f.supabase.from("event_application_questions")
    // Every question has the same text, so only ids tell them apart.
    .insert(Array.from({ length: count }, (_, sort_order) => ({ event_id: eventId, question: "Why?", response_type: "short_text" as const, sort_order })))
    .select("id, sort_order");
  if (error) throw error;
  return data.sort((a, b) => a.sort_order! - b.sort_order!).map((question) => question.id);
}
async function addApplications(f: Fixtures, eventId: string, userIds: string[], status: "submitted" | "draft" = "submitted") {
  const { data, error } = await f.supabase.from("event_applications")
    .insert(userIds.map((user_id) => ({ event_id: eventId, user_id, status }))).select("id, user_id");
  if (error) throw error;
  const byUser = new Map(data.map((row) => [row.user_id, row.id]));
  return userIds.map((id) => byUser.get(id)!);
}
async function answer(f: Fixtures, rows: { application_id: string; event_application_question_id: string; response: string }[]) {
  for (let from = 0; from < rows.length; from += 500) {
    const { error } = await f.supabase.from("event_application_responses").insert(rows.slice(from, from + 500));
    if (error) throw error;
  }
}

describe("applicant export", () => {
  it("denies basic and anonymous database callers", () => withFixtures(async (f) => {
    const event = await f.createEvent({ requires_application: true });
    const basic = await f.createUser();
    const ids = await addApplications(f, event.id, [basic.id]);
    for (const db of [clientAs(basic), clientAs(null)]) await expect(fetchApplicantExport(db, event.id, ids)).rejects.toMatchObject({ code: "42501" });
  }));

  it("skips drafts, other events' applications and unknown ids, even for a client past RLS", () => withFixtures(async (f) => {
    const admin = await f.createUser({ role_access: "admin" });
    const [one, two, drafter] = [await f.createUser({ first_name: "One" }), await f.createUser({ first_name: "Two" }), await f.createUser()];
    const event = await f.createEvent({ requires_application: true });
    const other = await f.createEvent({ requires_application: true, slug: `integration-other-${f.tag}` });
    const [first, second] = await addQuestions(f, event.id, 2);
    const [oneId, twoId] = await addApplications(f, event.id, [one.id, two.id]);
    const [draftId] = await addApplications(f, event.id, [drafter.id], "draft");
    const [otherId] = await addApplications(f, other.id, [one.id]);
    await answer(f, [
      { application_id: oneId, event_application_question_id: first, response: "First" },
      { application_id: oneId, event_application_question_id: second, response: "Second" },
      { application_id: draftId, event_application_question_id: first, response: "Private draft" },
    ]);
    const note = await f.supabase.from("application_review_notes").insert({ application_id: oneId, author_id: admin.id, body: "Private note" }).select("id").single();
    if (note.error) throw note.error;
    f.track("application_review_notes", note.data.id);

    for (const db of [clientAs(admin), f.supabase]) {
      // The service role has no auth.uid(), so stand in for the check it can't pass.
      const client = db === f.supabase
        ? new Proxy(db, { get: (target, key) => key === "rpc" ? async () => ({ data: true, error: null }) : Reflect.get(target, key, target) })
        : db;
      const { applicants, questions } = await fetchApplicantExport(client, event.id, [otherId, twoId, draftId, randomUUID(), oneId]);
      expect(questions.map((question) => question.id)).toEqual([first, second]);
      expect(applicants.map((applicant) => applicant.applicationId)).toEqual([twoId, oneId]);
      expect([...applicants[0].responses]).toEqual([]);
      expect(Object.fromEntries(applicants[1].responses)).toEqual({ [first]: "First", [second]: "Second" });
      expect(JSON.stringify({ applicants, questions })).not.toContain("Private note");
    }
  }));

  it("reads every answer beyond the API's row cap", () => withFixtures(async (f) => {
    const admin = await f.createUser({ role_access: "admin" });
    const event = await f.createEvent({ requires_application: true });
    const questions = await addQuestions(f, event.id, 11);
    // Profile-only accounts, so no Auth logins are created.
    const users = Array.from({ length: 120 }, (_, i) => ({ id: randomUUID(), email: `${f.tag}-bulk-${i}@example.test`, first_name: "Bulk", last_name: String(i), role_access: "basic" as const }));
    const inserted = await f.supabase.from("user_info").insert(users);
    if (inserted.error) throw inserted.error;
    for (const user of users) f.track("user_info", user.id);
    const ids = await addApplications(f, event.id, users.map((user) => user.id));
    await answer(f, ids.flatMap((application_id, i) => questions.map((id, q) => ({ application_id, event_application_question_id: id, response: `${i}/${q}` }))));

    const asked = ids.toReversed();
    const { applicants } = await fetchApplicantExport(clientAs(admin), event.id, asked);
    expect(applicants.map((applicant) => applicant.applicationId)).toEqual(asked);
    for (const [index, applicant] of applicants.entries()) {
      expect(questions.map((id) => applicant.responses.get(id))).toEqual(questions.map((_, q) => `${ids.length - 1 - index}/${q}`));
    }
  }), 60000);
});
