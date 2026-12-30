"use client";

import { Fragment, useId, useState, useTransition } from "react";

import { EventDescription as RichText } from "@/components/shared/EventDescription";
import { Hubbo } from "@/components/shared/Hubbo";
import { RecordPanel } from "@/components/shared/RecordDrawer";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { EMAIL_MESSAGE_LIMIT, hasMessage, isMessageEmail, isMessageTooLong, parseEmailMessage, type MessageEmail } from "@/lib/email-messages";
import { descriptionText, type EventDescription } from "@/lib/event-description";
import { isAlwaysOn, type ALWAYS_ON_EMAILS, type EventEmail } from "@/lib/supabase-helpers/event-emails";
import { EVENT_REMINDER_KINDS, type EventReminderKind } from "@/lib/supabase-helpers/event-reminders";
import type { SaveEventEmailResult } from "../../event-email-actions";
import { eventEmailCopy, type EventEmailContext } from "../../lib/event-email-preview";
import { eventEmailVersion, REMINDER_LABELS, reminderSendTime, type EventEmailSetting } from "../../lib/event-emails";
import { RichTextEditor } from "../event-form/RichTextEditor";
import { useEventEmails } from "./EventEmailsProvider";

const PLACEHOLDERS: Record<MessageEmail, string> = {
  received: "E.g. What happens next, or who to contact",
  accepted: "E.g. What to bring, or a link to join the Discord",
  waitlisted: "E.g. Other ways to get involved",
  rejected: "E.g. Other ways to get involved",
  offer_reminder: "E.g. Who to contact with questions",
  registration_confirmed: "E.g. What to bring, or a link to join the Discord",
  event_reminder: "E.g. What to bring, or how to find the room",
};

const ALWAYS_ON: Record<(typeof ALWAYS_ON_EMAILS)[number], string> = {
  accepted: "Always on, because offers expire.",
  registration_confirmed: "Always on, because it’s their receipt.",
  refund_issued: "Always on, because it’s their record of the refund.",
};

/** What the preview can't show about the real emails. */
function previewNote(email: EventEmail, reminder: EventReminderKind, severalReminders: boolean, editable: boolean): string | null {
  if (email === "accepted" || email === "offer_reminder") return "Each email shows the applicant’s own deadline.";
  if (editable && email === "rejected") return "Your message replaces the closing paragraph.";
  if (email === "registration_confirmed") return "Each email shows what that person paid and their order ID.";
  if (email === "event_reminder" && severalReminders) {
    return `This is the ${REMINDER_LABELS[reminder]} reminder.${editable ? " Your message goes in all of them." : ""}`;
  }
  if (email === "refund_issued") return "This is a full refund. Each email shows that person’s own refund and order ID.";
  return null;
}

/** Who the preview is addressed to. */
const READER = { first_name: "Maya", last_name: "Chen" };

const SAVE_FAILED: SaveEventEmailResult = { ok: false, error: "Couldn’t save. Try again." };

export interface EventEmailPanelProps {
  context: EventEmailContext;
  email: EventEmail;
  /** The email's name in the list. */
  title: string;
  setting: EventEmailSetting;
  /** Why the daily cap will hold some reminders back, if it will. */
  capWarning: string | null;
  /** When the page loaded, to tell which reminder times have passed. */
  now: number;
  /** The event is over: everything still shows, and nothing can be edited. */
  locked: boolean;
}

/**
 * One of the event's emails, in the drawer over the Emails tab: its switch, a
 * reminder's times, and a preview with the message box in it. One Save for all
 * of it, live at once. Key it by email.
 */
export function EventEmailPanel({ context, email, title, setting, capWarning, now, locked }: EventEmailPanelProps) {
  const uid = useId();
  const { eventId, client, test } = useEventEmails();
  // What is stored, as it was on opening or on the last save here: a refresh
  // behind the panel must not pass a newer version off as the one being edited.
  const [stored, setStored] = useState(setting);
  const [enabled, setEnabled] = useState(stored.enabled);
  const [times, setTimes] = useState(stored.reminder?.times ?? []);
  const [message, setMessage] = useState(stored.message);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const editable = !locked && isMessageEmail(email);
  const isReminder = email === "event_reminder";
  const invalid = isMessageTooLong(message) || (isReminder && enabled && times.length === 0);
  const dirty =
    enabled !== stored.enabled ||
    times.join() !== (stored.reminder?.times ?? []).join() ||
    JSON.stringify(message) !== JSON.stringify(stored.message);
  // A time that passed before it was chosen won't go out.
  const missed = EVENT_REMINDER_KINDS.filter((kind) => isMissed(kind, context.event.starts_at, now, stored, times));
  // The preview shows the next one to go, and needs one even with none left.
  const shownReminder = times.find((kind) => !missed.includes(kind)) ?? times[0] ?? "1d";

  const save = () =>
    startSaving(async () => {
      if (!isMessageEmail(email)) return;
      setError(null);
      const result = await client
        .save({ eventId, email, enabled, ...(isReminder ? { times } : {}), message, version: stored.version })
        .catch(() => SAVE_FAILED);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const next = afterSave(stored, enabled, times, parseEmailMessage(message) ?? null);
      setStored({ ...next, message });
      setTimes(next.reminder?.times ?? []);
      toast.success("Changes saved");
    });

  return (
    <RecordPanel
      title={`${title} email`}
      subtitle={
        locked
          ? "This event is over, so its emails can’t be changed."
          : editable
            ? "Changes reach every email that hasn’t been sent yet."
            : "This email can’t be changed."
      }
      dirty={dirty}
      footer={
        editable ? (
          <>
            {error ? <p role="alert" className="basis-full text-small text-destructive">{error}</p> : null}
            <Button
              type="button"
              variant="ghost"
              loading={test.sending}
              disabled={saving || test.coolingDown || isMessageTooLong(message)}
              className="mr-auto -ml-4"
              onClick={() => test.send(email, message, shownReminder)}
            >
              {test.coolingDown ? "Test sent" : "Send test to me"}
            </Button>
            <Button type="button" loading={saving} disabled={!dirty || invalid} onClick={save}>Save</Button>
          </>
        ) : null
      }
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-enabled`}>Send this email</Label>
          <p id={`${uid}-enabled-note`} className="text-small text-muted-foreground">
            {isAlwaysOn(email)
              ? ALWAYS_ON[email]
              : enabled
                ? "Turning it off also stops any still waiting to go out."
                : "Off. Turning it on won’t send the ones missed in the meantime."}
          </p>
        </div>
        <Switch
          id={`${uid}-enabled`}
          aria-describedby={`${uid}-enabled-note`}
          checked={enabled}
          disabled={locked || saving || isAlwaysOn(email)}
          onCheckedChange={setEnabled}
        />
      </div>
      {isReminder && enabled ? (
        <>
          <ReminderTimes
            times={times}
            missed={missed}
            disabled={locked || saving}
            onChange={setTimes}
          />
          {capWarning && !locked ? <Alert variant="warning">{capWarning}</Alert> : null}
        </>
      ) : null}
      <EmailPreview
        email={email}
        context={context}
        reminder={shownReminder}
        severalReminders={times.length > 1}
        message={message}
        messageBox={
          editable ? <MessageBox email={email} initial={stored.message} disabled={saving} onChange={setMessage} /> : null
        }
      />
    </RecordPanel>
  );
}

/** What is stored once a save went through, worked out as the database does. */
function afterSave(
  before: EventEmailSetting,
  enabled: boolean,
  times: EventReminderKind[],
  message: EventDescription | null
): EventEmailSetting {
  if (!before.reminder) return { enabled, message, reminder: null, version: eventEmailVersion(enabled, message) };
  // Off with nothing ticked keeps the last choice.
  const kept = times.length > 0 ? times : before.reminder.times;
  const savedAt = new Date().toISOString();
  const since: typeof before.reminder.since = {};
  for (const kind of enabled ? kept : []) {
    const start = before.enabled && before.reminder.times.includes(kind) ? before.reminder.since[kind] : savedAt;
    if (start) since[kind] = start;
  }
  return { enabled, message, reminder: { times: kept, since }, version: eventEmailVersion(enabled, message, kept) };
}

/** Whether a reminder's send time passed before it was ticked or reminders were turned on. */
function isMissed(kind: EventReminderKind, startsAt: string | null, now: number, stored: EventEmailSetting, times: EventReminderKind[]) {
  const sendTime = reminderSendTime(startsAt, kind);
  if (sendTime === null) return false;
  const on = stored.enabled && stored.reminder?.times.includes(kind) && times.includes(kind);
  const since = stored.reminder?.since[kind];
  return sendTime <= (on ? (since ? Date.parse(since) : -Infinity) : now);
}

function ReminderTimes({ times, missed, disabled, onChange }: {
  times: EventReminderKind[];
  /** The ones that won't go out, ticked or not. */
  missed: EventReminderKind[];
  disabled: boolean;
  onChange: (times: EventReminderKind[]) => void;
}) {
  const uid = useId();

  return (
    <Field role="group" aria-labelledby={`${uid}-label`} data-invalid={times.length === 0 || undefined}>
      <p id={`${uid}-label`} className="text-body-medium">When to send</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {EVENT_REMINDER_KINDS.map((kind) => (
          <div key={kind} className="flex items-center gap-3">
            <Checkbox
              id={`${uid}-${kind}`}
              checked={times.includes(kind)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                onChange(EVENT_REMINDER_KINDS.filter((other) => (other === kind ? checked : times.includes(other))))
              }
            />
            <Label htmlFor={`${uid}-${kind}`} className="flex flex-wrap items-baseline gap-x-2">
              {REMINDER_LABELS[kind]} before
              {missed.includes(kind) ? <span className="text-small font-normal text-muted-foreground">Already passed</span> : null}
            </Label>
          </div>
        ))}
      </div>
      {times.length === 0 ? <FieldError>Choose at least one.</FieldError> : null}
    </Field>
  );
}

/**
 * The email as its reader sees it, with the message box where the message goes,
 * or the message itself when it can't be edited. The words around it are the
 * email's own (`eventEmailCopy`).
 */
function EmailPreview({ email, context, reminder, severalReminders, message, messageBox }: {
  email: EventEmail;
  context: EventEmailContext;
  /** The reminder shown. */
  reminder: EventReminderKind;
  severalReminders: boolean;
  message: EventDescription | null;
  messageBox: React.ReactNode;
}) {
  const copy = eventEmailCopy(email, context, READER, hasMessage(message), reminder);
  const note = previewNote(email, reminder, severalReminders, messageBox !== null);

  return <div className="space-y-3">
    <p className="text-small break-words text-muted-foreground">Subject: <span className="text-foreground">{copy.subject}</span></p>
    <div className="rounded-xl border border-border bg-section p-3 sm:p-4">
      <div className="space-y-4 rounded-xl bg-card p-5 sm:p-6">
        {copy.hubbo && <Hubbo emotion={copy.hubbo} className="mx-auto" />}
        <p className="text-subheading break-words">{copy.heading}</p>
        <p className="break-words text-muted-foreground">{copy.intro}</p>
        {copy.details?.length ? (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-small">
            {copy.details.map(({ label, value }) => (
              <Fragment key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </Fragment>
            ))}
          </dl>
        ) : null}
        {messageBox ?? (message ? <RichText rich={message} text={null} /> : null)}
        {copy.paragraphs.map(paragraph => <p key={paragraph} className="text-muted-foreground">{paragraph}</p>)}
        {/* A picture of the email's button, so it isn't one here. */}
        {copy.button && <span className="inline-block rounded-md bg-foreground px-6 py-3 text-button text-background">{copy.button}</span>}
        <p className="pt-2 text-small text-muted-foreground">UBC UX Hub</p>
      </div>
    </div>
    {note && <p className="text-small text-muted-foreground">{note}</p>}
  </div>;
}

function MessageBox({ email, initial, disabled, onChange }: {
  email: MessageEmail;
  initial: EventDescription | null;
  disabled: boolean;
  onChange: (message: EventDescription | null) => void;
}) {
  const uid = useId();
  // What is in the box, blank lines and all; the panel only hears of a message
  // with words in it, so clearing the box is the same as never writing one.
  const [draft, setDraft] = useState(initial);
  const text = draft ? descriptionText(draft) : "";

  return (
    <Field>
      <div className="flex justify-between gap-3"><FieldLabel id={`${uid}-label`} className="text-small font-medium">Your message (optional)</FieldLabel><span id={`${uid}-count`} className="shrink-0 text-small text-muted-foreground">{text.length.toLocaleString("en-CA")} / {EMAIL_MESSAGE_LIMIT.toLocaleString("en-CA")}</span></div>
      <RichTextEditor
        id={`${uid}-message`}
        value={text}
        rich={draft}
        disabled={disabled}
        className="min-h-24"
        placeholder={PLACEHOLDERS[email]}
        labelledBy={`${uid}-label`}
        describedBy={`${uid}-count`}
        invalid={text.length > EMAIL_MESSAGE_LIMIT}
        onChange={(_text, rich) => { setDraft(rich); onChange(hasMessage(rich) ? rich : null); }}
      />
    </Field>
  );
}
