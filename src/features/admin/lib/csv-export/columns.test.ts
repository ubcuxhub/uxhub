import { describe, expect, it } from "vitest";
import { toCsv, type CsvColumn } from "@/lib/csv";
import type { EventRow } from "@/lib/supabase/models";
import type { AdminEventTableRow } from "../admin-event-table";
import { ATTENDEE_COLUMNS, EVENT_COLUMNS, TEAM_MEMBER_COLUMNS, USER_COLUMNS, applicantColumns } from "./columns";

const cells = <Row,>(columns: readonly CsvColumn<Row>[], row: Row) =>
  Object.fromEntries(columns.map((column) => [column.header, column.value(row)]));
const headers = <Row,>(columns: readonly CsvColumn<Row>[]) => columns.map((column) => column.header);

describe("user columns", () => {
  const user = {
    name: "Renée 王", email: "a@example.test", role: "basic", membershipType: "nonUbc", membershipExpiry: "2027-05-01T06:59:00Z",
    faculty: null, major: "Design", school: "UBC", studyYear: "5+", createdAt: "2026-11-24T00:00:00Z",
  };
  it("has the ten approved columns, with Pacific dates and the tier as the table names it", () => {
    expect(cells(USER_COLUMNS, user)).toEqual({
      "Name": "Renée 王", "Email": "a@example.test", "Role": "basic", "Membership type": "Non UBC", "Membership expiry": "2027-04-30",
      "Faculty": null, "Major": "Design", "School": "UBC", "Study year": "5+", "Account creation date": "2026-11-23",
    });
  });
  it("does not export unrelated properties", () => {
    expect(toCsv(USER_COLUMNS, [{ ...user, student_number: "private-secret" }])).not.toContain("private-secret");
  });
});

describe("event columns", () => {
  const row = (event: Partial<EventRow>, rest: Partial<AdminEventTableRow> = {}): AdminEventTableRow => ({
    event: {
      name: "UXathon", starts_at: "2026-11-21T03:00:00Z", ends_at: "2026-11-21T07:00:00Z", status: "active",
      publish_at: null, max_capacity: 60, requires_application: true, ...event,
    } as EventRow,
    registrationCount: 7, registrationOpen: true, applicationsToReview: 0, ...rest,
  });
  it("reads as the table does, in Pacific Time", () => {
    expect(cells(EVENT_COLUMNS, row({}))).toEqual({
      "Name": "UXathon", "Start": "2026-11-20 20:00", "End": "2026-11-21 00:00", "Status": "Active",
      "Registration": "Open", "Registered": 7, "Capacity": 60, "Applications to review": 0,
    });
  });
  it("covers drafts, scheduled drafts, unset values and events without applications", () => {
    expect(cells(EVENT_COLUMNS, row({ status: "draft", starts_at: null, ends_at: null, max_capacity: null, requires_application: false })))
      .toMatchObject({ "Start": "", "End": "", "Status": "Draft", "Registration": "N/A", "Capacity": null, "Applications to review": null });
    expect(cells(EVENT_COLUMNS, row({ status: "draft", publish_at: "2026-11-20T18:00:00Z" })).Status).toBe("Scheduled Nov 20");
    expect(cells(EVENT_COLUMNS, row({}, { registrationOpen: false })).Registration).toBe("Closed");
  });
});

describe("applicant columns", () => {
  type Question = Parameters<typeof applicantColumns>[0][number];
  type Applicant = Parameters<typeof applicantColumns>[1][number];
  const question = (id: string, text: string, rest: Partial<Question> = {}): Question => ({
    id, question: text, response_type: "long_text", response_options: null, retired_at: null, ...rest,
  });
  const applicant = (responses: Record<string, string> = {}, rest: Partial<Applicant> = {}): Applicant => ({
    applicationId: "app", userId: "user", name: "Ana Lee", email: "ana@example.test", program: "Design", year: "5+",
    studentStatus: "undergraduate", membership: "nonUbc", appliedAt: "2026-10-02T03:00:00Z", status: "accepted",
    offerExpiresAt: "2026-11-02T07:45:00Z", hasTicket: true, state: "registered", responses: new Map(Object.entries(responses)), ...rest,
  });
  const base = ["Name", "Email", "Program", "Year", "Student status", "Membership", "Applied date", "Status", "Offer deadline"];

  it("words the applicant's details and status as the list does", () => {
    const columns = applicantColumns([], []);
    expect(headers(columns)).toEqual(base);
    expect(cells(columns, applicant())).toEqual({
      "Name": "Ana Lee", "Email": "ana@example.test", "Program": "Design", "Year": "5th year or later", "Student status": "Undergraduate",
      "Membership": "Non UBC", "Applied date": "2026-10-01", "Status": "Going", "Offer deadline": "2026-11-02 00:45",
    });
    expect(cells(columns, applicant({}, { year: null, studentStatus: null, membership: null, offerExpiresAt: null, state: "offer_expired" })))
      .toMatchObject({ "Year": null, "Student status": null, "Membership": "Non-member", "Status": "Offer expired", "Offer deadline": "" });
  });
  it("writes readable answers, leaving missing ones empty", () => {
    const columns = applicantColumns([
      question("text", "Why?"),
      question("many", "Pick any", { response_type: "checkbox", response_options: ["Research", "Design, UI"] }),
      question("file", "Resume", { response_type: "file_upload" }),
    ], []);
    const answered = applicant({ text: "Because\nI like it", many: '["Research","Design, UI"]', file: "user/app/q/My resume.pdf" });
    expect(cells(columns, answered)).toMatchObject({ "Why?": "Because\nI like it", "Pick any": "Research; Design, UI", "Resume": "My resume.pdf" });
    expect(cells(columns, applicant({ many: "Research, Design, UI" }))).toMatchObject({ "Why?": "", "Pick any": "Research; Design, UI", "Resume": "" });
    expect(cells(columns, applicant({ many: "[]" }))["Pick any"]).toBe("");
  });
  it("keeps answers to questions with the same text apart, and escapes typed formulas", () => {
    const columns = applicantColumns([question("one", "=Why?"), question("two", "=Why?"), question("three", "Email")], []);
    const [head, line] = toCsv(columns, [applicant({ one: "First", two: "=HYPERLINK()", three: "Third" })]).split("\r\n");
    expect(head).toMatch(/"Email",.*"'=Why\?","'=Why\? \(2\)","Email \(2\)"$/);
    expect(line).toMatch(/"First","'=HYPERLINK\(\)","Third"$/);
  });
  it("gives a retired question a column only when someone exported answered it", () => {
    const questions = [question("old", "Old", { retired_at: "2026-10-01T00:00:00Z" }), question("new", "New")];
    expect(headers(applicantColumns(questions, [applicant({ new: "Yes" })]))).toEqual([...base, "New"]);
    expect(headers(applicantColumns(questions, [applicant(), applicant({ old: "Yes" })]))).toEqual([...base, "Old", "New"]);
  });
});

describe("roster columns", () => {
  it("lists a team's member, and blanks for a team without any", () => {
    expect(cells(TEAM_MEMBER_COLUMNS, { team: "Pixel Pushers", name: "Bo Lee", email: "bo@example.test" }))
      .toEqual({ "Team": "Pixel Pushers", "Name": "Bo Lee", "Email": "bo@example.test" });
    expect(toCsv(TEAM_MEMBER_COLUMNS, [{ team: "Empty", name: null, email: null }])).toContain('"Empty","",""');
  });
  it("gives the check-in time in Pacific Time, blank without one", () => {
    const ada = { name: "Ada", email: "ada@example.test", checkedInAt: "2026-11-21T03:05:00Z" };
    expect(cells(ATTENDEE_COLUMNS, ada)).toEqual({ "Name": "Ada", "Email": "ada@example.test", "Checked in at": "2026-11-20 20:05" });
    expect(cells(ATTENDEE_COLUMNS, { ...ada, checkedInAt: null })["Checked in at"]).toBe("");
  });
});
