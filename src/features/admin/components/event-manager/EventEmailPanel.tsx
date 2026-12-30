"use client";

import { Fragment, useId, useState, useTransition } from "react";

import { EventDescription as RichText } from "@/components/shared/EventDescription";
import { Hubbo } from "@/components/shared/Hubbo";
import { RecordPanel } from "@/components/shared/RecordDrawer";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { EMAIL_MESSAGE_LIMIT, hasMessage, isMessageEmail, isMessageTooLong, parseEmailMessage, type MessageEmail } from "@/lib/email-messages";
import { descriptionText, type EventDescription } from "@/lib/event-description";
import type { EventEmail } from "@/lib/supabase-helpers/event-emails";
import { REMINDER_SCHEDULES, type ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import type { SaveEventEmailResult } from "../../event-email-actions";
import { eventEmailCopy, type EventEmailContext } from "../../lib/event-email-preview";
import { REMINDER_LABELS, type EventEmailMessage } from "../../lib/event-emails";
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

/** What the preview can't show about the real emails. */
function previewNote(email: EventEmail, reminderSchedule: string, editable: boolean): string | null {
  if (email === "accepted" || email === "offer_reminder") return "Each email shows the applicant’s own deadline.";
  if (editable && email === "rejected") return "Your message replaces the closing paragraph.";
  if (email === "registration_confirmed") return "Each email shows what that person paid and their order ID.";
  if (editable && email === "event_reminder" && reminderSchedule === "both") return "Your message goes in both reminders.";
  if (email === "refund_issued") return "This is a full refund. Each email shows that person’s own refund and order ID.";
  return null;
}

/** Who the preview is addressed to. */
const READER = { first_name: "Maya", last_name: "Chen" };

const SAVE_FAILED: SaveEventEmailResult = { ok: false, error: "Couldn’t save. Try again." };

/** One separately saved part of an email, as a sentence names it. */
interface Part {
  name: string;
  save: () => Promise<SaveEventEmailResult>;
  /** Makes what was just saved the value the next save starts from. */
  onSaved: () => void;
}

/** What a save left unsaved, and why. Null when everything was saved. */
function describeFailure(results: { name: string; result: SaveEventEmailResult }[]): string | null {
  const errors = results.flatMap(({ name, result }) => (result.ok ? [] : [{ name, error: result.error }]));
  if (errors.length === 0) return null;
  const reasons = [...new Set(errors.map(({ error }) => error))].join(" ");
  if (results.length === 1) return reasons;
  const saved = results.find(({ result }) => result.ok);
  return saved
    ? `The ${saved.name} was saved, but the ${errors[0].name} wasn’t. ${reasons}`
    : `Nothing was saved. ${reasons}`;
}

export interface EventEmailPanelProps {
  context: EventEmailContext;
  email: EventEmail;
  /** The email's name in the list. */
  title: string;
  /** Null for an email that takes no message. */
  message: EventEmailMessage | null;
  reminderSchedule: ReminderSchedule;
  /** Whether "Application received" goes out. */
  applicationReceived: boolean;
  /** The event is over: everything still shows, and nothing can be edited. */
  locked: boolean;
}

/**
 * One of the event's emails, in the drawer over the Emails tab: its switch or
 * reminder choice, and a preview with the message box in it. One Save, live at
 * once. Key it by email.
 */
export function EventEmailPanel({ context, email, title, message: latest, reminderSchedule, applicationReceived, locked }: EventEmailPanelProps) {
  const uid = useId();
  const { eventId, client, test } = useEventEmails();
  // What is stored, as it was on opening or on the last save here: a refresh
  // behind the panel must not pass a newer version off as the one being edited.
  const [stored, setStored] = useState({
    message: latest?.message ?? null,
    version: latest?.version ?? "null",
    schedule: reminderSchedule,
    received: applicationReceived,
  });
  const [message, setMessage] = useState(stored.message);
  const [schedule, setSchedule] = useState(stored.schedule);
  const [received, setReceived] = useState(stored.received);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const editable = !locked && isMessageEmail(email);
  const tooLong = isMessageTooLong(message);

  // The switch, the reminder choice and the message are saved by separate
  // calls, so each keeps its own stored value: a retry sends only what's left.
  const parts: Part[] = [];
  if (received !== stored.received) {
    parts.push({
      name: "on/off choice",
      save: () => client.saveReceived({ eventId, enabled: received, expected: stored.received }),
      onSaved: () => setStored((current) => ({ ...current, received })),
    });
  }
  if (schedule !== stored.schedule) {
    parts.push({
      name: "reminder time",
      save: () => client.saveReminder({ eventId, schedule, expected: stored.schedule }),
      onSaved: () => setStored((current) => ({ ...current, schedule })),
    });
  }
  if (isMessageEmail(email) && JSON.stringify(message) !== JSON.stringify(stored.message)) {
    parts.push({
      name: "message",
      save: () => client.saveMessage({ eventId, email, message, version: stored.version }),
      // Stored as the server parses it.
      onSaved: () => setStored((current) => ({ ...current, message, version: JSON.stringify(parseEmailMessage(message) ?? null) })),
    });
  }
  const dirty = parts.length > 0;

  const save = () =>
    startSaving(async () => {
      setError(null);
      const results: { name: string; result: SaveEventEmailResult }[] = [];
      // One failing doesn't stop the other.
      for (const part of parts) {
        const result = await part.save().catch(() => SAVE_FAILED);
        if (result.ok) part.onSaved();
        results.push({ name: part.name, result });
      }
      const failure = describeFailure(results);
      setError(failure);
      if (!failure) toast.success("Changes saved");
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
              disabled={saving || test.coolingDown || tooLong}
              className="mr-auto -ml-4"
              onClick={() => test.send(email, message, schedule)}
            >
              {test.coolingDown ? "Test sent" : "Send test to me"}
            </Button>
            <Button type="button" loading={saving} disabled={!dirty || tooLong} onClick={save}>Save</Button>
          </>
        ) : null
      }
    >
      {email === "received" ? (
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${uid}-received`}>Send this email</Label>
          <Switch id={`${uid}-received`} checked={received} disabled={locked || saving} onCheckedChange={setReceived} />
        </div>
      ) : null}
      {email === "event_reminder" ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <Label htmlFor={`${uid}-schedule`}>When to send</Label>
          <Select value={schedule} disabled={locked || saving} onValueChange={(value) => setSchedule(value as ReminderSchedule)}>
            <SelectTrigger id={`${uid}-schedule`} className="sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {REMINDER_SCHEDULES.map((option) => (
                  <SelectItem key={option} value={option}>{REMINDER_LABELS[option]}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <EmailPreview
        email={email}
        context={{ ...context, event: { ...context.event, reminder_schedule: schedule } }}
        message={message}
        messageBox={
          editable ? <MessageBox email={email} initial={stored.message} disabled={saving} onChange={setMessage} /> : null
        }
      />
    </RecordPanel>
  );
}

/**
 * The email as its reader sees it, with the message box where the message goes,
 * or the message itself when it can't be edited. The words around it are the
 * email's own (`eventEmailCopy`).
 */
function EmailPreview({ email, context, message, messageBox }: {
  email: EventEmail;
  context: EventEmailContext;
  message: EventDescription | null;
  messageBox: React.ReactNode;
}) {
  const copy = eventEmailCopy(email, context, READER, hasMessage(message));
  const note = previewNote(email, context.event.reminder_schedule, messageBox !== null);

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
