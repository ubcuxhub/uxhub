"use client";

import { useEffect, useId, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { PageContainer } from "@/components/shared/PageContainer";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { isMessageEmail, type MessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import { cn } from "@/lib/utils";
import { REMINDER_SCHEDULES, type ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import type { EventEmailContext } from "../../lib/event-email-preview";
import { REMINDER_LABELS, type EventEmailGroup, type EventEmailMessages, type EventEmailRow } from "../../lib/event-emails";
import { EventEmailEditor } from "./EventEmailEditor";
import { eventEmailsClient, type EventEmailsClient } from "./event-emails-client";

/** Tests share the daily email quota with real emails, so they can't be sent back to back. */
const TEST_COOLDOWN_MS = 30_000;

export interface EventEmailsProps {
  eventId: string;
  /** What the previews say about the event. */
  context: EventEmailContext;
  groups: EventEmailGroup[];
  messages: EventEmailMessages;
  reminderSchedule: ReminderSchedule;
  /** Whether "Application received" goes out. */
  applicationReceived: boolean;
  /** Why emails aren't sending, if they aren't. */
  notice: string | null;
  /** Today's use of the daily cap, in a line. */
  usage: string;
  /** The event is over: everything still shows, and nothing can be edited. */
  locked: boolean;
  client?: EventEmailsClient;
}

/**
 * The event manager's Emails tab: every email the event sends and how many
 * went out. A row opens its message; two also hold a control that saves at once.
 */
export function EventEmails({ eventId, context, groups, messages, reminderSchedule, applicationReceived, notice, usage, locked, client = eventEmailsClient }: EventEmailsProps) {
  const [editing, setEditing] = useState<{ email: MessageEmail; title: string } | null>(null);
  const test = useTestEmail(client, eventId);
  const failed = groups.some((group) => group.rows.some((row) => row.counts.failed > 0));

  return (
    <PageContainer className="flex flex-col gap-6">
      {notice ? <Alert variant="neutral">{notice}</Alert> : null}
      <p className="text-small text-muted-foreground">{usage}</p>
      {groups.map((group) => (
        <Card key={group.title} className="gap-2 pb-3">
          <CardHeader>
            <CardTitle>
              <h2>{group.title}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border-subtle">
              {group.rows.map((row) => {
                const { email, name } = row;
                const editable = isMessageEmail(email);
                const custom = editable && messages[email].message !== null;
                return (
                  <EmailRow
                    key={email}
                    row={custom ? { ...row, when: `${row.when} · Custom message` } : row}
                    onOpen={editable && !locked ? () => setEditing({ email, title: name }) : undefined}
                    control={
                      email === "received" ? (
                        <ReceivedSwitch eventId={eventId} enabled={applicationReceived} disabled={locked} client={client} />
                      ) : email === "event_reminder" ? (
                        <ReminderSelect eventId={eventId} schedule={reminderSchedule} disabled={locked} client={client} />
                      ) : null
                    }
                  />
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ))}
      <p className="text-small text-muted-foreground">
        Sent means our email provider accepted it, not that it reached the inbox.{failed ? " Failed emails won’t be tried again." : null}
      </p>
      {editing ? (
        <EventEmailEditor
          key={editing.email}
          eventId={eventId}
          context={context}
          email={editing.email}
          title={editing.title}
          loaded={messages[editing.email]}
          client={client}
          test={test}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </PageContainer>
  );
}

/**
 * The whole row opens the message: the button's `after` covers it, and a control
 * sits above that. On a phone the reminder's menu wraps onto its own line.
 */
function EmailRow({ row, control, onOpen }: { row: EventEmailRow; control?: ReactNode; onOpen?: () => void }) {
  const text = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-medium">{row.name}</span>
        <span className="text-small text-muted-foreground">{row.when}</span>
      </span>
      <EmailStatus row={row} />
    </>
  );
  const textLayout = "flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 text-left sm:flex-row sm:items-center";
  return (
    <li className="py-1">
      <div
        className={cn(
          "relative -mx-3 flex flex-wrap items-center gap-x-3 gap-y-3 rounded-lg px-3 py-2 sm:flex-nowrap",
          onOpen && "transition-colors duration-fast has-[>button:hover]:bg-accent"
        )}
      >
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className={cn(textLayout, "cursor-pointer outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:focus-ring")}
          >
            {text}
          </button>
        ) : (
          <div className={textLayout}>{text}</div>
        )}
        {control}
        {onOpen ? (
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <span className="hidden w-4 shrink-0 sm:block" />
        )}
      </div>
    </li>
  );
}

/** "70 sent, 37 waiting, 1 failed": only failures stand out. */
function EmailStatus({ row: { counts, idle } }: { row: EventEmailRow }) {
  const parts = (["sent", "waiting", "failed"] as const).filter((key) => counts[key] > 0);
  if (parts.length === 0) return idle ? <span className="text-small text-muted-foreground">{idle}</span> : null;
  return (
    <span className="text-small tabular-nums text-muted-foreground">
      {parts.map((key, index) => (
        <span key={key}>
          {index > 0 ? ", " : null}
          <span className={key === "failed" ? "font-medium text-destructive" : undefined}>
            {counts[key].toLocaleString("en-CA")} {key}
          </span>
        </span>
      ))}
    </span>
  );
}

function ReminderSelect({ eventId, schedule, disabled, client }: { eventId: string; schedule: ReminderSchedule; disabled: boolean; client: EventEmailsClient }) {
  const id = useId();
  const [saving, startSaving] = useTransition();
  const [shown, setShown] = useOptimistic(schedule);

  const save = (next: ReminderSchedule) =>
    startSaving(async () => {
      setShown(next);
      try {
        const result = await client.saveReminder({ eventId, schedule: next, expected: schedule });
        if (result.ok) toast.success("Reminder saved");
        else toast.error(result.error);
      } catch {
        toast.error("Couldn’t save. Try again.");
      }
    });

  return (
    <div className="relative order-last w-full sm:order-none sm:w-auto">
      <Select value={shown} disabled={disabled || saving} onValueChange={(value) => save(value as ReminderSchedule)}>
        <SelectTrigger id={id} aria-label="When reminders go out" className="sm:w-64">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {REMINDER_SCHEDULES.map((option) => (
              <SelectItem key={option} value={option}>
                {REMINDER_LABELS[option]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function ReceivedSwitch({ eventId, enabled, disabled, client }: { eventId: string; enabled: boolean; disabled: boolean; client: EventEmailsClient }) {
  const [saving, startSaving] = useTransition();
  const [shown, setShown] = useOptimistic(enabled);

  const save = (next: boolean) =>
    startSaving(async () => {
      setShown(next);
      try {
        const result = await client.saveReceived({ eventId, enabled: next, expected: enabled });
        if (result.ok) toast.success(next ? "Application received emails are on" : "Application received emails are off");
        else toast.error(result.error);
      } catch {
        toast.error("Couldn’t save. Try again.");
      }
    });

  return (
    <Switch
      aria-label="Send application received emails"
      className="relative"
      checked={shown}
      disabled={disabled || saving}
      onCheckedChange={save}
    />
  );
}

/** Test emails. The wait outlives the editor, so closing it doesn't skip it. */
function useTestEmail(client: EventEmailsClient, eventId: string) {
  const [sending, startSending] = useTransition();
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), TEST_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const send = (email: MessageEmail, message: EventDescription | null) =>
    startSending(async () => {
      try {
        const result = await client.sendTest({ eventId, email, message });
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

  return { sending, coolingDown, send };
}
