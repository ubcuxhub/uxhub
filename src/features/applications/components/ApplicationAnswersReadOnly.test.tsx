// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { ApplicationQuestion } from "../lib/application-form";
import { ApplicationAnswersReadOnly } from "./ApplicationAnswersReadOnly";

afterEach(cleanup);

const question = (overrides: Partial<ApplicationQuestion>): ApplicationQuestion => ({
  id: "q",
  question: "Why?",
  description: null,
  response_type: "short_text",
  is_required: true,
  max_char_limit: null,
  response_options: null,
  ...overrides,
});

it("tells a blank answer from a question the applicant was never asked", () => {
  render(
    <ApplicationAnswersReadOnly
      submittedAt="2026-12-01T10:00:00Z"
      questions={[
        question({ id: "old", question: "Asked", created_at: "2026-11-01T10:00:00Z" }),
        question({ id: "new", question: "Added later", created_at: "2026-12-02T10:00:00Z" }),
      ]}
      answers={{ old: "", new: "" }}
    />
  );
  expect(screen.getAllByText("Not answered")).toHaveLength(1);
  expect(screen.getAllByText("Not asked")).toHaveLength(1);
});

it("labels a retired question and notes reworded ones with the date", () => {
  render(
    <ApplicationAnswersReadOnly
      submittedAt="2026-12-01T10:00:00Z"
      questions={[
        question({ id: "a", question: "Retired one", retired_at: "2026-12-03T10:00:00Z" }),
        question({ id: "b", question: "Reworded one", content_edited_at: "2026-12-04T20:00:00Z" }),
        question({ id: "c", question: "Plain one" }),
      ]}
      answers={{ a: "An old answer", b: "Fine", c: "Fine" }}
    />
  );
  expect(screen.getByText("Retired")).toBeTruthy();
  expect(screen.getByText("An old answer")).toBeTruthy();
  const note = screen.getByText("Edited after applications opened");
  expect(note.getAttribute("title")).toMatch(/^Reworded Dec 4, 2026/);
  expect(screen.getAllByText("Edited after applications opened")).toHaveLength(1);
});

it("says nothing extra without a submission time", () => {
  render(
    <ApplicationAnswersReadOnly
      questions={[question({ created_at: "2030-01-01T00:00:00Z" })]}
      answers={{ q: "" }}
    />
  );
  expect(screen.getByText("Not answered")).toBeTruthy();
});

const comfort = [
  "1 (Little to no experience)",
  "2",
  "3",
  "4",
  "5 (Very comfortable/Experienced)",
];

it("shows a rating against its whole scale", () => {
  render(
    <ApplicationAnswersReadOnly
      questions={[
        question({ id: "r", response_type: "multiple_choice", response_options: comfort }),
      ]}
      answers={{ r: "2" }}
    />
  );
  expect(screen.getByText("2 out of 5")).toBeTruthy();
  // The other steps are drawn too, so a reviewer sees where 2 sits.
  expect(screen.getByText("4")).toBeTruthy();
});

it("spells out an end of the scale that carries a label", () => {
  render(
    <ApplicationAnswersReadOnly
      questions={[
        question({ id: "r", response_type: "multiple_choice", response_options: comfort }),
      ]}
      answers={{ r: "5 (Very comfortable/Experienced)" }}
    />
  );
  expect(screen.getByText("5 out of 5")).toBeTruthy();
  expect(screen.getByText("5 (Very comfortable/Experienced)")).toBeTruthy();
});

it("keeps a choice among words as plain text", () => {
  render(
    <ApplicationAnswersReadOnly
      questions={[
        question({
          id: "f",
          response_type: "multiple_choice",
          response_options: ["Arts", "Sciences"],
        }),
      ]}
      answers={{ f: "Arts" }}
    />
  );
  expect(screen.getByText("Arts")).toBeTruthy();
  expect(screen.queryByText(/out of/)).toBeNull();
});
