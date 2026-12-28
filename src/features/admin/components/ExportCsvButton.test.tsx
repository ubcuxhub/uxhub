// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ExportCsvButton } from "./ExportCsvButton";

const download = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ pending: false }));
vi.mock("../lib/use-csv-export", () => ({ useCsvExport: () => ({ download, pending: state.pending }) }));
beforeAll(() => {
  globalThis.ResizeObserver = class ResizeObserver { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => { download.mockReset(); state.pending = false; });
afterEach(cleanup);

const button = () => screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement;
const show = (ids: string[], total = 142) =>
  render(<ExportCsvButton endpoint="/export" ids={ids} count={{ shown: ids.length, total, noun: { one: "user", other: "users" } }} />);

it("exports the ids it is given and says how many in its tooltip", async () => {
  show(["b", "a"]);
  act(() => button().focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Export 2 of 142 users");
  fireEvent.click(button());
  expect(download).toHaveBeenCalledExactlyOnceWith(["b", "a"]);
});
it("is disabled when nothing matches and while a download is pending, keeping its name", () => {
  show([]);
  expect(button().disabled).toBe(true);
  cleanup();
  state.pending = true;
  show(["a"]);
  expect(button().disabled).toBe(true);
  expect(button().getAttribute("aria-busy")).toBe("true");
});
