"use client";

import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from "react";

import { toast } from "@/components/ui/toast";
import type { MessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import { eventEmailsClient, type EventEmailsClient } from "./event-emails-client";

/** Tests share the daily email quota with real emails, so they can't be sent back to back. */
const TEST_COOLDOWN_MS = 30_000;

interface EventEmailsContextValue {
  eventId: string;
  client: EventEmailsClient;
  test: {
    sending: boolean;
    coolingDown: boolean;
    send: (email: MessageEmail, message: EventDescription | null, reminderSchedule: ReminderSchedule) => void;
  };
}

const EventEmailsContext = createContext<EventEmailsContextValue | null>(null);

export function useEventEmails() {
  const context = useContext(EventEmailsContext);
  if (!context) throw new Error("EventEmailPanel must be inside EventEmailsProvider");
  return context;
}

/**
 * What the Emails tab's panels share. It sits in the tab's layout, so the wait
 * between test emails outlives closing a panel or opening another email.
 */
export function EventEmailsProvider({ eventId, client = eventEmailsClient, children }: {
  eventId: string;
  client?: EventEmailsClient;
  children: ReactNode;
}) {
  const [sending, startSending] = useTransition();
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), TEST_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const send: EventEmailsContextValue["test"]["send"] = (email, message, reminderSchedule) =>
    startSending(async () => {
      try {
        const result = await client.sendTest({ eventId, email, message, reminderSchedule });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success(`Test email sent to ${result.sentTo}`);
        setCoolingDown(true);
      } catch {
        toast.error("Couldn’t send the test email. Try again.");
      }
    });

  return <EventEmailsContext value={{ eventId, client, test: { sending, coolingDown, send } }}>{children}</EventEmailsContext>;
}
