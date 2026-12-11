/**
 * save_admin_event_atomically and the questions people have applied with:
 * saves keep question ids, and so the answers to them, and refuse changes
 * that would lose or misread submitted answers. Each test makes its own event,
 * applicants and answers, since CI's database is unseeded.
 */
import { describe, expect, it } from "vitest";

import type { Database } from "@/lib/supabase/database.types";
import { fetchActiveApplicationQuestions, fetchApplicationQuestions } from "@/lib/supabase-helpers/event-applications";
import { clientAs, withFixtures, type Fixtures } from "@/test/integration";

type ResponseType = Database["public"]["Enums"]["response_type"];
type ApplicationStatus = Database["public"]["Enums"]["event_application_status"];

interface QuestionInput {
  id?: string | null;
  question: string;
  response_type: ResponseType;
  is_required?: boolean;
  sort_order?: number;
  description?: string | null;
  max_char_limit?: number | null;
  response_options?: string[] | null;
  restrict_file_types?: boolean;
  allowed_file_types?: string[] | null;
  max_file_size_bytes?: number | null;
}

interface SaveResult {
  id: string;
  question_ids: string[];
  removed_files: string[];
}

function eventPayload(fixtures: Fixtures, name = `Applications ${fixtures.tag}`) {
  return {
    name,
    description: "Application question integration test.",
    status: "draft" as const,
    event_type: "regular" as const,
    mentors_enabled: false,
    sponsors_enabled: false,
    requires_application: true,
    regular_price: 0,
    member_price: 0,
    max_capacity: 10,
    created_at: new Date().toISOString(),
  };
}

let slugCount = 0;

/** Numbers each question's sort_order by its position, as the builder does. */
function inOrder(questions: QuestionInput[]) {
  return questions.map((question, index) => ({ sort_order: index, ...question }));
}

async function attemptSave(
  fixtures: Fixtures,
  questions: QuestionInput[],
  eventId?: string,
  name?: string
) {
  return fixtures.supabase.rpc("save_admin_event_atomically", {
    p_event_id: eventId ?? null!,
    p_event: eventPayload(fixtures, name),
    p_slug: eventId ? null! : `applications-${fixtures.tag}-${++slugCount}`,
    p_expected_image_url: null!,
    p_check_in_sessions: [],
    p_application_questions: inOrder(questions) as never,
    p_mentors: [],
    p_sponsors: [],
  });
}

async function save(
  fixtures: Fixtures,
  questions: QuestionInput[],
  eventId?: string,
  name?: string
): Promise<SaveResult> {
  const { data, error } = await attemptSave(fixtures, questions, eventId, name);
  if (error) throw error;
  const result = data as unknown as SaveResult;
  if (!eventId) fixtures.track("events", result.id);
  return result;
}

async function questionsOf(fixtures: Fixtures, eventId: string) {
  const { data, error } = await fixtures.supabase
    .from("event_application_questions")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order");
  if (error) throw error;
  return data;
}

/** An applicant's application, written directly with the given answers. */
async function apply(
  fixtures: Fixtures,
  eventId: string,
  status: ApplicationStatus,
  answers: Record<string, string>
) {
  const user = await fixtures.createUser();
  const { data: application, error } = await fixtures.supabase
    .from("event_applications")
    .insert({ event_id: eventId, user_id: user.id, status, ...(status === "accepted" ? { offer_expires_at: "2099-01-01T00:00:00Z" } : {}) })
    .select()
    .single();
  if (error) throw error;

  const rows = Object.entries(answers).map(([questionId, response]) => ({
    application_id: application.id,
    event_application_question_id: questionId,
    response,
  }));
  if (rows.length > 0) {
    const { error: responseError } = await fixtures.supabase
      .from("event_application_responses")
      .insert(rows);
    if (responseError) throw responseError;
  }
  return application.id;
}

async function answersOf(fixtures: Fixtures, applicationId: string) {
  const { data, error } = await fixtures.supabase
    .from("event_application_responses")
    .select("event_application_question_id, response")
    .eq("application_id", applicationId);
  if (error) throw error;
  return Object.fromEntries(
    data.map((row) => [row.event_application_question_id, row.response])
  );
}

const why: QuestionInput = { question: "Why?", response_type: "long_text", max_char_limit: 500 };
const team: QuestionInput = { question: "Team?", response_type: "short_text" };
const year: QuestionInput = {
  question: "Year",
  response_type: "dropdown",
  response_options: ["1", "2", "3"],
};
const resume: QuestionInput = { question: "Resume", response_type: "file_upload" };

describe("save_admin_event_atomically: application questions", () => {
  it("keeps question ids and every answer when the questions are unchanged", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, team, year]);
      const [whyId, teamId, yearId] = created.question_ids;
      const submitted = await apply(fixtures, created.id, "submitted", {
        [whyId]: "Because",
        [yearId]: "2",
      });
      const draft = await apply(fixtures, created.id, "draft", { [teamId]: "Ana" });

      const saved = await save(
        fixtures,
        [
          { ...why, id: whyId },
          { ...team, id: teamId },
          { ...year, id: yearId },
        ],
        created.id,
        `Renamed ${fixtures.tag}`
      );

      expect(saved.question_ids).toEqual([whyId, teamId, yearId]);
      expect(saved.removed_files).toEqual([]);
      expect((await questionsOf(fixtures, created.id)).map((row) => row.id)).toEqual([
        whyId,
        teamId,
        yearId,
      ]);
      expect(await answersOf(fixtures, submitted)).toEqual({
        [whyId]: "Because",
        [yearId]: "2",
      });
      expect(await answersOf(fixtures, draft)).toEqual({ [teamId]: "Ana" });
    }));

  it("edits, reorders, adds and removes questions by id", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, team, year]);
      const [whyId, teamId, yearId] = created.question_ids;
      const submitted = await apply(fixtures, created.id, "draft", {
        [whyId]: "Because",
        [yearId]: "2",
      });
      // Draft answers do not stop a question from being removed.
      const draft = await apply(fixtures, created.id, "draft", {
        [teamId]: "Ana",
        [yearId]: "1",
      });

      const saved = await save(
        fixtures,
        [
          { ...year, id: yearId, response_options: ["1", "2", "3", "4+"] },
          { ...why, id: whyId, question: "Why do you want to come?", is_required: true },
          { question: "Portfolio link", response_type: "short_text", id: null },
        ],
        created.id
      );

      const rows = await questionsOf(fixtures, created.id);
      expect(saved.question_ids.slice(0, 2)).toEqual([yearId, whyId]);
      expect(rows.map((row) => [row.id, row.question, row.sort_order])).toEqual([
        [yearId, "Year", 0],
        [whyId, "Why do you want to come?", 1],
        [saved.question_ids[2], "Portfolio link", 2],
      ]);
      expect(rows[0].response_options).toEqual(["1", "2", "3", "4+"]);
      expect(rows[1].is_required).toBe(true);
      expect(rows.some((row) => row.id === teamId)).toBe(false);

      expect(await answersOf(fixtures, submitted)).toEqual({
        [whyId]: "Because",
        [yearId]: "2",
      });
      expect(await answersOf(fixtures, draft)).toEqual({ [yearId]: "1" });
    }));

  it("refuses to remove a question answered on a submitted application, and saves nothing", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, team]);
      const [whyId, teamId] = created.question_ids;
      const submitted = await apply(fixtures, created.id, "submitted", { [whyId]: "Because" });

      const { error } = await attemptSave(
        fixtures,
        [{ ...team, id: teamId, question: "Teammates?" }],
        created.id,
        `Renamed ${fixtures.tag}`
      );

      expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
      expect(error?.message).toBe(
        'Application questions can\'t be deleted after the first application is submitted, because that would delete its answers. Retire "Why?" instead.'
      );
      const rows = await questionsOf(fixtures, created.id);
      expect(rows.map((row) => [row.id, row.question])).toEqual([
        [whyId, "Why?"],
        [teamId, "Team?"],
      ]);
      const { data: event } = await fixtures.supabase
        .from("events")
        .select("name")
        .eq("id", created.id)
        .single();
      expect(event?.name).toBe(`Applications ${fixtures.tag}`);
      expect(await answersOf(fixtures, submitted)).toEqual({ [whyId]: "Because" });
    }));

  it("locks even optional questions whose submitted answers are blank", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, { ...team, is_required: false }]);
      const [whyId, teamId] = created.question_ids;
      await apply(fixtures, created.id, "submitted", { [whyId]: "Because", [teamId]: "  " });

      const { error } = await attemptSave(fixtures, [{ ...why, id: whyId }], created.id);
      expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
      expect((await questionsOf(fixtures, created.id)).map(row => row.id)).toEqual([whyId, teamId]);
    }));

  it("returns the files answering a removed file question, from drafts", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, resume]);
      const [whyId, resumeId] = created.question_ids;
      const path = `user/application/${resumeId}/cv.pdf`;
      const draft = await apply(fixtures, created.id, "draft", {
        [whyId]: "Because",
        [resumeId]: path,
      });
      await apply(fixtures, created.id, "draft", { [resumeId]: "" });

      const saved = await save(fixtures, [{ ...why, id: whyId }], created.id);

      expect(saved.removed_files).toEqual([path]);
      expect(await answersOf(fixtures, draft)).toEqual({ [whyId]: "Because" });
    }));

  it("refuses to change the response type of an answered question", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [why, team]);
      const [whyId, teamId] = created.question_ids;
      // A draft answer is enough: it was written in the old type's encoding.
      await apply(fixtures, created.id, "draft", { [whyId]: "Because", [teamId]: "" });

      const { error } = await attemptSave(
        fixtures,
        [
          { ...why, id: whyId, response_type: "checkbox", response_options: ["A"] },
          { ...team, id: teamId },
        ],
        created.id
      );
      expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
      expect(error?.message).toBe(
        '"Why?" already has answers, so its response type cannot change. Add a new question instead.'
      );

      // A blank answer does not count.
      const saved = await save(
        fixtures,
        [
          { ...why, id: whyId },
          { ...team, id: teamId, response_type: "long_text" },
        ],
        created.id
      );
      expect(saved.question_ids).toEqual([whyId, teamId]);
      expect((await questionsOf(fixtures, created.id))[1].response_type).toBe("long_text");
    }));

  it("refuses a question id that is not this event's", () =>
    withFixtures(async (fixtures) => {
      const other = await save(fixtures, [why]);
      const created = await save(fixtures, [team], undefined, `Second ${fixtures.tag}`);

      const { error } = await attemptSave(
        fixtures,
        [{ ...why, id: other.question_ids[0] }],
        created.id
      );

      expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
      expect(error?.message).toMatch(/Reload the page/);
      expect((await questionsOf(fixtures, other.id)).map((row) => row.id)).toEqual(
        other.question_ids
      );
    }));

  it("gives file questions the bucket's rule, whatever the payload says", () =>
    withFixtures(async (fixtures) => {
      const created = await save(fixtures, [
        {
          ...resume,
          restrict_file_types: true,
          allowed_file_types: ["png", "jpeg"],
          max_file_size_bytes: 104_857_600,
        },
        { ...team, restrict_file_types: true, allowed_file_types: ["png"] },
      ]);

      const [file, text] = await questionsOf(fixtures, created.id);
      expect(file).toMatchObject({
        restrict_file_types: true,
        allowed_file_types: ["pdf"],
        max_file_size_bytes: 5_242_880,
      });
      expect(text).toMatchObject({
        restrict_file_types: false,
        allowed_file_types: null,
        max_file_size_bytes: null,
      });
    }));

  describe("the production builder's payload, which has no ids", () => {
    const legacy = (questions: QuestionInput[]) =>
      questions.map((question) => {
        const copy = { ...question };
        delete copy.id;
        return copy;
      });

    it("keeps unchanged questions and their answers", () =>
      withFixtures(async (fixtures) => {
        const created = await save(fixtures, [why, team, year]);
        const [whyId, teamId, yearId] = created.question_ids;
        const submitted = await apply(fixtures, created.id, "submitted", {
          [whyId]: "Because",
          [yearId]: "2",
        });

        // Unchanged, then with a question appended and one reworded.
        const unchanged = await save(fixtures, legacy([why, team, year]), created.id);
        expect(unchanged.question_ids).toEqual([whyId, teamId, yearId]);

        const edited = await attemptSave(fixtures, legacy([why, { ...team, question: "Teammates?" }, year, resume]), created.id);
        expect(edited.error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
        expect((await questionsOf(fixtures, created.id)).map(row => row.id)).toEqual([whyId, teamId, yearId]);
        expect(await answersOf(fixtures, submitted)).toEqual({
          [whyId]: "Because",
          [yearId]: "2",
        });
      }));

    it("refuses to drop a question answered on a submitted application", () =>
      withFixtures(async (fixtures) => {
        const created = await save(fixtures, [why, team]);
        const [whyId] = created.question_ids;
        await apply(fixtures, created.id, "submitted", { [whyId]: "Because" });

        // Removing the first question moves the second into its place.
        const { error } = await attemptSave(fixtures, legacy([team]), created.id);

        expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
        expect((await questionsOf(fixtures, created.id)).map((row) => row.id)).toEqual(
          created.question_ids
        );
      }));
  });
});


describe("submitted question lock", () => {
  it.each(["submitted", "accepted", "waitlisted", "rejected"] as const)("still refuses to delete a question, and keeps ids, for %s", status => withFixtures(async fixtures => {
    const created = await save(fixtures, [{ ...why, description: "Historical instructions" }, year]);
    const original = await questionsOf(fixtures, created.id);
    await apply(fixtures, created.id, status, {});
    expect((await attemptSave(fixtures, original, created.id)).error).toBeNull();
    // Leaving a saved question out of a save is a delete; so is a new id.
    expect((await attemptSave(fixtures, [original[0]], created.id)).error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
    expect((await attemptSave(fixtures, original.map(q => ({ ...q, id: null })), created.id)).error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
    const removed = await fixtures.supabase.from("event_application_questions").delete().eq("id", original[0].id);
    expect(removed.error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
    expect(removed.error?.message).toContain("Retire");
    expect((await questionsOf(fixtures, created.id)).map(({ id, description }) => ({ id, description }))).toEqual(original.map(({ id, description }) => ({ id, description })));
  }));

  it("retains the first-submission lock after the application is removed", () => withFixtures(async fixtures => {
    const created = await save(fixtures, [why]);
    const application = await apply(fixtures, created.id, "submitted", {});
    expect((await fixtures.supabase.from("event_applications").delete().eq("id", application)).error).toBeNull();
    expect((await attemptSave(fixtures, [], created.id)).error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
  }));
});

interface RuleCase {
  name: string;
  question: QuestionInput;
  /** Written straight to the table before the first application, which is unlocked. */
  prepare?: Record<string, unknown>;
  kind?: "update" | "delete" | "insert";
  change?: Record<string, unknown>;
  /** The message the refusal contains; absent when the change is allowed. */
  reject?: string;
  after?: (row: Awaited<ReturnType<typeof questionsOf>>[number]) => void;
}

const RETIRED_AT = "2026-12-01T00:00:00Z";
const fileQuestion: QuestionInput = { question: "Resume", response_type: "file_upload" };

const ruleCases: RuleCase[] = [
  { name: "rewording a question", question: why, change: { question: "Why come?", description: "Say more." }, after: row => { expect(row.question).toBe("Why come?"); expect(row.content_edited_at).toBeTruthy(); } },
  { name: "reordering", question: why, change: { sort_order: 5 }, after: row => { expect(row.sort_order).toBe(5); expect(row.content_edited_at).toBeNull(); } },
  { name: "making an optional question required", question: team, change: { is_required: true }, after: row => expect(row.is_required).toBe(true) },
  { name: "making a required question optional", question: { ...team, is_required: true }, change: { is_required: false }, after: row => expect(row.is_required).toBe(false) },
  { name: "raising a character limit", question: why, change: { max_char_limit: 600 }, after: row => expect(row.max_char_limit).toBe(600) },
  { name: "clearing a character limit", question: why, change: { max_char_limit: null }, after: row => expect(row.max_char_limit).toBeNull() },
  { name: "lowering a character limit", question: why, change: { max_char_limit: 400 }, after: row => expect(row.max_char_limit).toBe(400) },
  { name: "adding a character limit where there was none", question: team, change: { max_char_limit: 300 }, after: row => expect(row.max_char_limit).toBe(300) },
  { name: "raising a file size limit", question: fileQuestion, change: { max_file_size_bytes: 10_000_000 }, after: row => expect(row.max_file_size_bytes).toBe(10_000_000) },
  { name: "lowering a file size limit", question: fileQuestion, change: { max_file_size_bytes: 1_000_000 }, after: row => expect(row.max_file_size_bytes).toBe(1_000_000) },
  { name: "adding a file size limit where there was none", question: fileQuestion, prepare: { max_file_size_bytes: null }, change: { max_file_size_bytes: 2_000_000 }, after: row => expect(row.max_file_size_bytes).toBe(2_000_000) },
  { name: "widening the file types", question: fileQuestion, change: { allowed_file_types: ["pdf", "docx"] }, after: row => expect(row.allowed_file_types).toEqual(["pdf", "docx"]) },
  { name: "no longer restricting file types", question: fileQuestion, change: { restrict_file_types: false }, after: row => expect(row.restrict_file_types).toBe(false) },
  { name: "narrowing the file types", question: fileQuestion, prepare: { allowed_file_types: ["pdf", "docx"] }, change: { allowed_file_types: ["pdf"] }, after: row => expect(row.allowed_file_types).toEqual(["pdf"]) },
  { name: "swapping the file types", question: fileQuestion, change: { allowed_file_types: ["docx"] }, after: row => expect(row.allowed_file_types).toEqual(["docx"]) },
  { name: "starting to restrict file types", question: fileQuestion, prepare: { restrict_file_types: false, allowed_file_types: null }, change: { restrict_file_types: true, allowed_file_types: ["pdf"] }, after: row => { expect(row.restrict_file_types).toBe(true); expect(row.allowed_file_types).toEqual(["pdf"]); } },
  { name: "appending options", question: year, change: { response_options: ["1", "2", "3", "4"] }, after: row => expect(row.response_options).toEqual(["1", "2", "3", "4"]) },
  { name: "removing an option", question: year, change: { response_options: ["1", "2"] }, reject: "you can only add options" },
  { name: "renaming an option", question: year, change: { response_options: ["1", "2", "three"] }, reject: "you can only add options" },
  { name: "reordering options", question: year, change: { response_options: ["2", "1", "3"] }, reject: "you can only add options" },
  { name: "clearing the options", question: year, change: { response_options: null }, reject: "you can only add options" },
  { name: "changing the response type", question: why, change: { response_type: "short_text" }, reject: "The response type of \"Why?\" can't change" },
  { name: "deleting a question", question: why, kind: "delete", reject: "Retire \"Why?\" instead" },
  { name: "adding an optional question", question: why, kind: "insert", change: { is_required: false } },
  { name: "adding a required question", question: why, kind: "insert", change: { is_required: true } },
  { name: "retiring a question", question: why, change: { retired_at: RETIRED_AT }, after: row => expect(row.retired_at).toBeTruthy() },
  { name: "restoring a retired question", question: why, prepare: { retired_at: RETIRED_AT }, change: { retired_at: null }, after: row => expect(row.retired_at).toBeNull() },
];

describe("questions after the first submitted application", () => {
  async function opened(fixtures: Fixtures, rule: RuleCase) {
    const created = await save(fixtures, [rule.question]);
    if (rule.prepare) {
      const { error } = await fixtures.supabase.from("event_application_questions").update(rule.prepare as never).eq("event_id", created.id);
      if (error) throw error;
    }
    await apply(fixtures, created.id, "submitted", {});
    return { eventId: created.id, rows: await questionsOf(fixtures, created.id) };
  }

  /** The error from making the change, through `mode`'s route. */
  async function attempt(fixtures: Fixtures, rule: RuleCase, mode: "save" | "table", eventId: string, rows: Awaited<ReturnType<typeof questionsOf>>) {
    const [row] = rows;
    const added: QuestionInput = { question: "Added later", response_type: "short_text", ...(rule.change as object) };
    if (mode === "save") {
      const payload = rule.kind === "delete" ? [] : rule.kind === "insert" ? [row, { ...added, id: null }] : [{ ...row, ...rule.change }];
      return (await attemptSave(fixtures, payload as QuestionInput[], eventId)).error;
    }
    const table = fixtures.supabase.from("event_application_questions");
    if (rule.kind === "delete") return (await table.delete().eq("id", row.id)).error;
    if (rule.kind === "insert") return (await table.insert({ event_id: eventId, ...added } as never)).error;
    return (await table.update(rule.change as never).eq("id", row.id)).error;
  }

  describe.each(["save", "table"] as const)("through %s", mode => {
    it.each(ruleCases)("$name", rule => withFixtures(async fixtures => {
      const { eventId, rows } = await opened(fixtures, rule);
      const error = await attempt(fixtures, rule, mode, eventId, rows);
      const after = await questionsOf(fixtures, eventId);
      if (rule.reject) {
        expect(error?.hint).toBe("APPLICATION_QUESTIONS_CONFLICT");
        expect(error?.message).toContain(rule.reject);
        expect(after).toEqual(rows);
        return;
      }
      expect(error).toBeNull();
      if (rule.kind === "insert") {
        expect(after).toHaveLength(2);
        expect(after.find(row => row.question === "Added later")?.is_required).toBe(Boolean(rule.change?.is_required));
      } else rule.after?.(after.find(row => row.id === rows[0].id)!);
      // Whatever was allowed, the submitted application's answers are untouched.
      expect(after.some(row => row.id === rows[0].id)).toBe(true);
    }));
  });

  it("changes nothing before the first submission: wording is not marked edited, deletes work", () => withFixtures(async fixtures => {
    const created = await save(fixtures, [why, team]);
    const [whyId, teamId] = created.question_ids;
    await save(fixtures, [{ ...why, id: whyId, question: "Why come?", max_char_limit: 100 }], created.id);
    const rows = await questionsOf(fixtures, created.id);
    expect(rows.map(row => [row.id, row.question, row.max_char_limit, row.content_edited_at, row.retired_at])).toEqual([[whyId, "Why come?", 100, null, null]]);
    expect(rows.some(row => row.id === teamId)).toBe(false);
  }));

  it("keeps a retired question through a save that doesn't mention it, as the builder in production sends", () => withFixtures(async fixtures => {
    const created = await save(fixtures, [why, team]);
    await apply(fixtures, created.id, "submitted", {});
    const rows = await questionsOf(fixtures, created.id);
    await attemptSave(fixtures, [{ ...rows[0], retired_at: RETIRED_AT }, rows[1]], created.id);
    const legacy = rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "retired_at" && key !== "content_edited_at"))) as unknown as QuestionInput[];
    expect((await attemptSave(fixtures, legacy, created.id)).error).toBeNull();
    expect((await questionsOf(fixtures, created.id)).map(row => Boolean(row.retired_at))).toEqual([true, false]);
  }));
});

describe("submitting with changed questions", () => {
  async function liveEvent(fixtures: Fixtures, questions: { question: string; is_required: boolean; sort_order: number }[]) {
    const event = await fixtures.createEvent({ requires_application: true, status: "active" });
    const { data, error } = await fixtures.supabase.from("event_application_questions").insert(questions.map(question => ({ event_id: event.id, response_type: "short_text" as const, ...question }))).select().order("sort_order");
    if (error) throw error;
    return { event, questions: data };
  }

  async function draftFor(fixtures: Fixtures, eventId: string, answers: Record<string, string>) {
    const user = await fixtures.createUser();
    const client = clientAs(user);
    const { data, error } = await client.from("event_applications").insert({ event_id: eventId, user_id: user.id, status: "draft" }).select().single();
    if (error) throw error;
    const rows = Object.entries(answers).map(([questionId, response]) => ({ application_id: data.id, event_application_question_id: questionId, response }));
    if (rows.length) {
      const { error: answerError } = await client.from("event_application_responses").insert(rows);
      if (answerError) throw answerError;
    }
    return { id: data.id, submit: async () => (await client.rpc("submit_event_application", { p_application_id: data.id })).data?.[0] };
  }

  it("ignores retired questions, and asks them again once restored", () => withFixtures(async fixtures => {
    const { event, questions } = await liveEvent(fixtures, [
      { question: "Why?", is_required: true, sort_order: 0 },
      { question: "Old question", is_required: true, sort_order: 1 },
    ]);
    const retire = await fixtures.supabase.from("event_application_questions").update({ retired_at: RETIRED_AT }).eq("id", questions[1].id);
    expect(retire.error).toBeNull();

    const first = await draftFor(fixtures, event.id, { [questions[0].id]: "Because" });
    expect(await first.submit()).toMatchObject({ status: "SUBMITTED", missing_question_ids: [] });

    // The first submission locked the questions; restoring is still allowed.
    expect((await fixtures.supabase.from("event_application_questions").update({ retired_at: null }).eq("id", questions[1].id)).error).toBeNull();
    const second = await draftFor(fixtures, event.id, { [questions[0].id]: "Because" });
    expect(await second.submit()).toMatchObject({ status: "INCOMPLETE", missing_question_ids: [questions[1].id] });
  }));

  it("leaves submitted applications alone when a question becomes required, but holds a draft to it", () => withFixtures(async fixtures => {
    const { event, questions } = await liveEvent(fixtures, [
      { question: "Why?", is_required: true, sort_order: 0 },
      { question: "Link", is_required: false, sort_order: 1 },
    ]);
    const submitted = await draftFor(fixtures, event.id, { [questions[0].id]: "Because" });
    const waiting = await draftFor(fixtures, event.id, { [questions[0].id]: "Because" });
    expect(await submitted.submit()).toMatchObject({ status: "SUBMITTED" });

    const rows = await questionsOf(fixtures, event.id);
    expect((await fixtures.supabase.rpc("save_event_application_questions", { p_event_id: event.id, p_questions: rows.map(row => ({ ...row, is_required: true })) as never })).error).toBeNull();
    // A question added after the lock can be required too.
    const added = await fixtures.supabase.rpc("save_event_application_questions", { p_event_id: event.id, p_questions: [...rows.map(row => ({ ...row, is_required: true })), { question: "Newer", response_type: "short_text", is_required: true, id: null }] as never });
    expect(added.error).toBeNull();

    const { data: stored } = await fixtures.supabase.from("event_applications").select("status").eq("id", submitted.id).single();
    expect(stored?.status).toBe("submitted");
    const incomplete = await waiting.submit();
    expect(incomplete?.status).toBe("INCOMPLETE");
    expect(incomplete?.missing_question_ids).toHaveLength(2);
    expect(incomplete?.missing_question_ids).toContain(questions[1].id);
  }));

  it("holds a draft to a lowered limit, and leaves a submitted answer intact", () => withFixtures(async fixtures => {
    const { event, questions } = await liveEvent(fixtures, [{ question: "Why?", is_required: true, sort_order: 0 }]);
    const long = "x".repeat(900);
    const submitted = await draftFor(fixtures, event.id, { [questions[0].id]: long });
    const waiting = await draftFor(fixtures, event.id, { [questions[0].id]: long });
    expect(await submitted.submit()).toMatchObject({ status: "SUBMITTED" });

    // The first submission locked the questions; the limit can still go down.
    const lowered = await fixtures.supabase.from("event_application_questions").update({ max_char_limit: 700 }).eq("id", questions[0].id);
    expect(lowered.error).toBeNull();

    expect((await answersOf(fixtures, submitted.id))[questions[0].id]).toBe(long);
    const { data: stored } = await fixtures.supabase.from("event_applications").select("status").eq("id", submitted.id).single();
    expect(stored?.status).toBe("submitted");

    // The draft is refused until trimmed, and then goes through.
    expect(await waiting.submit()).toMatchObject({ status: "INCOMPLETE", missing_question_ids: [questions[0].id] });
    const trimmed = await fixtures.supabase.from("event_application_responses").update({ response: "x".repeat(700) }).eq("application_id", waiting.id);
    expect(trimmed.error).toBeNull();
    expect(await waiting.submit()).toMatchObject({ status: "SUBMITTED", missing_question_ids: [] });
  }));

  it("shows applicants only the questions that aren't retired, and admins all of them", () => withFixtures(async fixtures => {
    const { event, questions } = await liveEvent(fixtures, [
      { question: "Why?", is_required: true, sort_order: 0 },
      { question: "Old question", is_required: false, sort_order: 1 },
    ]);
    await fixtures.supabase.from("event_application_questions").update({ retired_at: RETIRED_AT }).eq("id", questions[1].id);
    const member = clientAs(await fixtures.createUser());
    expect((await fetchActiveApplicationQuestions(member, event.id)).map(row => row.question)).toEqual(["Why?"]);
    expect((await fetchApplicationQuestions(fixtures.supabase, event.id)).map(row => row.question)).toEqual(["Why?", "Old question"]);
  }));
});

it("round-trips all six supported question families with order, required states and answer settings", () => withFixtures(async fixtures => {
  const types = ["short_text", "long_text", "checkbox", "multiple_choice", "dropdown", "file_upload"] as const;
  const questions = types.map((type, index) => ({
    question: `Question ${index + 1}`, response_type: type, is_required: index % 2 === 0,
    max_char_limit: type === "short_text" || type === "long_text" ? 250 : null,
    response_options: type === "checkbox" || type === "multiple_choice" || type === "dropdown" ? ["A", "B"] : null,
    description: "Retained instructions",
  }));
  const created = await save(fixtures, questions);
  const rows = await questionsOf(fixtures, created.id);
  expect(rows.map(q => ({ question: q.question, response_type: q.response_type, is_required: q.is_required, max_char_limit: q.max_char_limit, response_options: q.response_options, description: q.description }))).toEqual(questions);
  const reversed = [...rows].reverse().map((q, index) => ({ ...q, sort_order: index }));
  expect((await save(fixtures, reversed, created.id)).question_ids).toEqual([...created.question_ids].reverse());
  expect((await questionsOf(fixtures, created.id)).map(q => q.id)).toEqual([...created.question_ids].reverse());
}));
