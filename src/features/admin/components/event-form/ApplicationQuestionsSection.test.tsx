// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useApplicationQuestions } from "../../hooks/use-application-questions";
import { ApplicationQuestionsSection } from "./ApplicationQuestionsSection";
import { act } from "react";

const questions = [
  { id: "one", question: "Why?", description: "Retained description", response: "short_text" as const, max_char_limit: 200, is_required: true, response_options: [] },
  { id: "two", question: "Year?", description: "", response: "dropdown" as const, max_char_limit: "" as const, is_required: false, response_options: ["1", "2"] },
];
afterEach(cleanup);
function Form({ locked = false }: { locked?: boolean }) {
  const form = useApplicationQuestions(() => {}, questions);
  return <><ApplicationQuestionsSection enabled registrationModeOwned locked={locked} savedQuestions={questions} applicationTemplate={form.applicationTemplate} questionErrors={form.questionErrors} onMove={form.moveApplicationQuestion} onEnabledChange={() => {}} onAdd={form.addApplicationQuestion} onRemove={form.removeApplicationQuestion} onUpdate={form.updateApplicationQuestion} onAddResponseOption={form.addResponseOption} onUpdateResponseOption={form.updateResponseOption} onRemoveResponseOption={form.removeResponseOption} /><output>{JSON.stringify(form.applicationTemplate)}</output></>;
}
it("edits and reorders questions while preserving ids and omitted historical descriptions", () => {
  render(<Form />);
  expect(screen.queryByLabelText(/Description/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Move question 2 up" }));
  const inputs = screen.getAllByLabelText("Question") as HTMLInputElement[];
  expect(inputs.map(input => input.value)).toEqual(["Year?", "Why?"]);
  fireEvent.change(inputs[1], { target: { value: "Why attend?" } });
  fireEvent.click(screen.getByRole("button", { name: "File upload" }));
  expect(screen.getByText(/Applicants upload one PDF/)).toBeTruthy();
  const values = JSON.parse(screen.getByRole("status").textContent!);
  expect(values[1]).toMatchObject({ id: "one", question: "Why attend?", description: "Retained description" });
  expect(values[2].response).toBe("file_upload");
});
it("keeps editing open after applications open, with only the type and saved options fixed", () => {
  render(<Form locked />);
  expect(screen.getByText(/Applications are open/)).toBeTruthy();
  expect(screen.getByText(/UX Hub execs can still reword/)).toBeTruthy();
  // Wording, order and "required" stay editable.
  const wording = screen.getAllByLabelText("Question") as HTMLInputElement[];
  expect(wording.every(input => !input.disabled)).toBe(true);
  expect((screen.getByRole("button", { name: "Move question 2 up" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getAllByRole("checkbox", { name: "Required" })[1] as HTMLInputElement).disabled).toBe(false);
  // The type is fixed, and says why.
  expect(screen.getAllByText("The response type can't change after applications open.")).toHaveLength(2);
  // A saved limit can be lowered, raised or cleared; tightening says who it binds.
  const limit = screen.getByLabelText(/Maximum characters/) as HTMLInputElement;
  expect(limit.min).toBe("1");
  expect(limit.disabled).toBe(false);
  fireEvent.change(limit, { target: { value: "100" } });
  expect(screen.getByText(/Submitted applications aren't re-checked, and a draft over the limit/)).toBeTruthy();
  expect(screen.queryByText(/you can only raise/)).toBeNull();
  fireEvent.change(limit, { target: { value: "300" } });
  expect(screen.queryByText(/a draft over the limit/)).toBeNull();
  // Saved options can't change, but new ones can be added and edited.
  expect((screen.getByLabelText("Question 2, option 1") as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Remove option 2" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Add Option" }));
  const added = screen.getByLabelText("Question 2, option 3") as HTMLInputElement;
  expect(added.disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Remove option 3" }) as HTMLButtonElement).disabled).toBe(false);
  // New questions can still be added.
  fireEvent.click(screen.getByRole("button", { name: "Short form" }));
  expect(screen.getAllByLabelText("Question")).toHaveLength(3);
});
it("lets a limit be added to a saved question whose answers have none", () => {
  const unlimited = [{ ...questions[0], max_char_limit: "" as const }];
  function Unlimited() {
    const form = useApplicationQuestions(() => {}, unlimited);
    return <ApplicationQuestionsSection enabled registrationModeOwned locked savedQuestions={unlimited} applicationTemplate={form.applicationTemplate} questionErrors={{}} onMove={() => {}} onEnabledChange={() => {}} onAdd={() => {}} onRemove={() => {}} onUpdate={form.updateApplicationQuestion} onAddResponseOption={() => {}} onUpdateResponseOption={() => {}} onRemoveResponseOption={() => {}} />;
  }
  render(<Unlimited />);
  const limit = screen.getByLabelText(/Maximum characters/) as HTMLInputElement;
  expect(limit.disabled).toBe(false);
  fireEvent.change(limit, { target: { value: "250" } });
  expect(limit.value).toBe("250");
  expect(screen.getByText(/a draft over the limit/)).toBeTruthy();
});
it("retires and restores a saved question, and only removes one that was never saved", () => {
  render(<Form locked />);
  expect(screen.queryByRole("button", { name: "Remove question 1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retire question 1" }));
  expect(screen.getByText("Retired")).toBeTruthy();
  expect(screen.getByText(/Hidden from applicants/)).toBeTruthy();
  let values = JSON.parse(screen.getByRole("status").textContent!);
  expect(values[0].id).toBe("one");
  expect(values[0].retired_at).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Move question 1 up" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Restore question 1" }));
  expect(screen.queryByText("Retired")).toBeNull();
  values = JSON.parse(screen.getByRole("status").textContent!);
  expect(values[0].retired_at).toBeNull();
  expect(screen.getByRole("button", { name: "Retire question 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Short form" }));
  expect(screen.getByRole("button", { name: "Remove question 3" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retire question 3" })).toBeNull();
});
it("says when a saved optional question becomes required", () => {
  render(<Form locked />);
  fireEvent.click(screen.getAllByRole("checkbox", { name: "Required" })[1]);
  expect(screen.getByText(/Submitted applications aren't re-checked/)).toBeTruthy();
});
it("keeps every control as before while applications are not open", () => {
  render(<Form />);
  expect((screen.getByLabelText(/Maximum characters/) as HTMLInputElement).min).toBe("1");
  expect((screen.getByLabelText("Question 2, option 1") as HTMLInputElement).disabled).toBe(false);
  expect(screen.getByRole("button", { name: "Remove question 1" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retire question 1" })).toBeNull();
});
it("moves question errors out of the way when indices change", () => {
  const { result } = renderHook(() => useApplicationQuestions(() => {}, questions));
  act(() => result.current.setQuestionErrors({ 0: "Required" }));
  act(() => result.current.moveApplicationQuestion(0, 1));
  expect(result.current.applicationTemplate.map(q => q.id)).toEqual(["two", "one"]);
  expect(result.current.questionErrors).toEqual({});
});

it("keeps Required choices independent and allows either to be turned off", () => {
  render(<Form />);
  const boxes = screen.getAllByRole("checkbox", { name: "Required" }) as HTMLInputElement[];
  expect(boxes.map(box => box.checked)).toEqual([true, false]);
  fireEvent.click(boxes[1]);
  expect(boxes.map(box => box.checked)).toEqual([true, true]);
  fireEvent.click(boxes[0]);
  expect(boxes.map(box => box.checked)).toEqual([false, true]);
  fireEvent.click(boxes[1]);
  expect(boxes.map(box => box.checked)).toEqual([false, false]);
});
