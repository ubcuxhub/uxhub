// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SubmittedApplicationRow } from "@/lib/supabase/models";

const updateApplicationDecisionAction = vi.hoisted(() => vi.fn());
vi.mock("@/features/admin/actions", () => ({ updateApplicationDecisionAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// Only its accept matters here: it's what a full event refuses.
vi.mock("./ApplicationDecisionCard", () => ({
  ApplicationDecisionCard: ({ onDecide }: { onDecide: (decision: string, deadline: string) => void }) => (
    <button onClick={() => onDecide("accept", "2099-01-08T07:59:00Z")}>Accept</button>
  ),
}));

import { ApplicationReviewClient, describeHeldSeats } from "./ApplicationReviewClient";

afterEach(cleanup);

const seats = { capacity: 40, tickets: 30, heldOffers: 10 };

describe("ApplicationReviewClient, accepting into a full event", () => {
  const openDialog = async (decisionsReleaseAt: string | null) => {
    updateApplicationDecisionAction.mockResolvedValue({ ok: false, reason: "OVER_CAPACITY", seats });
    render(
      <ApplicationReviewClient
        eventName="UXathon"
        application={
          {
            id: "app-1",
            status: "submitted",
            submitted_at: "2026-10-24T18:00:00Z",
            created_at: "2026-10-24T18:00:00Z",
            offer_expires_at: null,
          } as SubmittedApplicationRow
        }
        hasTicket={false}
        applicant={{ name: "Ada Lovelace", email: "ada@example.com" } as never}
        questions={[]}
        answers={{}}
        backHref="/admin/events/e1/review-applications"
        pager={{ position: 1, total: 1, scope: "Submitted", previous: null, next: null }}
        defaultDeadline={{ date: null, time: null } as never}
        decisionsReleaseAt={decisionsReleaseAt}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    return (await screen.findByRole("dialog")).textContent;
  };

  it("counts offers out once decisions are released", async () => {
    expect(await openDialog("2020-01-01T00:00:00Z")).toContain(
      "40 of 40 seats are held: 30 going, 10 offers out. Accepting Ada holds one more seat"
    );
  });

  it("calls them accepted until then", async () => {
    expect(await openDialog("2099-01-01T00:00:00Z")).toContain(
      "40 of 40 seats are held: 30 going, 10 accepted (not released). Accepting Ada"
    );
  });

  it("reads the same without a release date", () => {
    expect(describeHeldSeats(seats, { released: false, releaseAt: null })).toBe(
      "40 of 40 seats are held: 30 going, 10 accepted (not released)."
    );
  });
});
