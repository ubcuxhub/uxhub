"use client";

import { Fragment, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Hubbo } from "@/components/shared/Hubbo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useNavigationGuard } from "@/hooks/use-navigation-guard";
import { EMAIL_MESSAGE_LIMIT, hasMessage, isMessageTooLong, type MessageEmail } from "@/lib/email-messages";
import { descriptionText, type EventDescription } from "@/lib/event-description";
import { cn } from "@/lib/utils";
import { eventEmailCopy, type EventEmailContext } from "../../lib/event-email-preview";
import type { EventEmailMessage } from "../../lib/event-emails";
import { RichTextEditor } from "../event-form/RichTextEditor";
import type { EventEmailsClient } from "./event-emails-client";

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
function previewNote(email: MessageEmail, reminderSchedule: string): string | null {
  if (email === "accepted" || email === "offer_reminder") return "Each email shows the applicant’s own deadline.";
  if (email === "rejected") return "Your message replaces the closing paragraph.";
  if (email === "registration_confirmed") return "Each email shows what that person paid and their order ID.";
  if (email === "event_reminder" && reminderSchedule === "both") return "Your message goes in both reminders.";
  return null;
}

/** Who the preview is addressed to. */
const READER = { first_name: "Maya", last_name: "Chen" };

export interface EventEmailEditorProps {
  eventId: string;
  context: EventEmailContext;
  email: MessageEmail;
  /** The email's name in the list. */
  title: string;
  loaded: EventEmailMessage;
  client: EventEmailsClient;
  test: { sending: boolean; coolingDown: boolean; send: (email: MessageEmail, message: EventDescription | null) => void };
  onClose: () => void;
}

/** One email with a message box in it, saved on its own and live at once. Mount it to open it. */
export function EventEmailEditor({ eventId, context, email, title, loaded: latest, client, test, onClose }: EventEmailEditorProps) {
  const router = useRouter();
  // As it was on opening: a refresh behind the dialog must not pass a newer
  // version off as the one being edited.
  const [loaded] = useState(latest);
  const [message, setMessage] = useState(loaded.message);
  // The dialog has no trigger, so it returns focus to the row itself.
  const openedFrom = useRef<Element | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  /** Asking to discard: `href` is where a held-back link was going. */
  const [leaving, setLeaving] = useState<{ href?: string } | null>(null);
  const dirty = JSON.stringify(message) !== JSON.stringify(loaded.message);
  const tooLong = isMessageTooLong(message);
  const guard = useNavigationGuard({ when: dirty, onBlocked: (href) => setLeaving({ href }) });

  const requestClose = () => {
    if (saving) return;
    if (dirty) setLeaving({});
    else onClose();
  };
  const discard = () => {
    guard.release();
    onClose();
    if (leaving?.href) router.push(leaving.href);
  };
  const save = () =>
    startSaving(async () => {
      setError(null);
      try {
        const result = await client.saveMessage({ eventId, email, message, version: loaded.version });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        toast.success("Message saved");
        onClose();
      } catch {
        setError("Couldn’t save. Try again.");
      }
    });

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && requestClose()}>
        <DialogContent
          mobileFullscreen
          closeDisabled={saving}
          className="sm:max-w-2xl sm:overflow-hidden"
          onOpenAutoFocus={() => {
            openedFrom.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (openedFrom.current instanceof HTMLElement) openedFrom.current.focus();
          }}
        >
          <div className="flex h-full min-h-0 flex-col sm:h-auto sm:max-h-[calc(100dvh-8.125rem)] sm:gap-5">
            <DialogHeader className="shrink-0 border-b border-border-subtle pt-5 pr-20 pb-5 pl-5 sm:border-0 sm:p-0 sm:pr-10">
              <DialogTitle>{title} email</DialogTitle>
              <DialogDescription>Changes reach every email that hasn’t been sent yet.</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:-mx-6 sm:px-6 sm:py-0">
              <EmailPreview email={email} context={context} initial={loaded.message} message={message} disabled={saving} onChange={setMessage} />
            </div>
            <DialogFooter className="grid shrink-0 grid-cols-2 gap-3 border-t border-border-subtle p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex sm:items-center sm:gap-2 sm:space-x-0 sm:border-0 sm:p-0">
              {error ? (
                <p role="alert" className="col-span-2 text-small text-destructive sm:mr-auto">{error}</p>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                loading={test.sending}
                disabled={saving || test.coolingDown || tooLong}
                className={cn("col-span-2", !error && "sm:mr-auto")}
                onClick={() => test.send(email, message)}
              >
                {test.coolingDown ? "Test sent" : "Send test to me"}
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>Cancel</Button>
              <Button type="button" loading={saving} disabled={!dirty || tooLong} onClick={save}>Save</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(open) => !open && setLeaving(null)}
        title="Discard changes?"
        description="Your unsaved changes will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        onConfirm={discard}
      />
    </>
  );
}

/**
 * The email as its reader sees it, with a message box where the message goes.
 * The words around it are the email's own (`eventEmailCopy`) and can't be
 * edited.
 */
function EmailPreview({ email, context, initial, message, disabled, onChange }: {
  email: MessageEmail;
  context: EventEmailContext;
  initial: EventDescription | null;
  message: EventDescription | null;
  disabled: boolean;
  onChange: (message: EventDescription | null) => void;
}) {
  const uid = useId();
  // What is in the box, blank lines and all; the editor only hears of a message
  // with words in it, so clearing the box is the same as never writing one.
  const [draft, setDraft] = useState(initial);
  const text = draft ? descriptionText(draft) : "";
  const copy = eventEmailCopy(email, context, READER, hasMessage(message));
  const note = previewNote(email, context.event.reminder_schedule);

  return <div className="space-y-3">
    <p className="text-small break-words text-muted-foreground">Subject: <span className="text-foreground">{copy.subject}</span></p>
    <div className="rounded-xl border border-border bg-section p-3 sm:p-6">
      <div className="mx-auto max-w-140 space-y-4 rounded-xl bg-card p-5 sm:p-8">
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
        <Field>
          <div className="flex justify-between gap-3"><FieldLabel id={`${uid}-label`} className="text-small font-medium">Your message (optional)</FieldLabel><span id={`${uid}-count`} className="shrink-0 text-caption text-muted-foreground">{text.length.toLocaleString("en-CA")} / {EMAIL_MESSAGE_LIMIT.toLocaleString("en-CA")}</span></div>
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
        {copy.paragraphs.map(paragraph => <p key={paragraph} className="text-muted-foreground">{paragraph}</p>)}
        {/* A picture of the email's button, so it isn't one here. */}
        {copy.button && <span className="inline-block rounded-md bg-foreground px-6 py-3 text-button text-background">{copy.button}</span>}
        <p className="pt-2 text-caption text-muted-foreground">UBC UX Hub</p>
      </div>
    </div>
    {note && <p className="text-small text-muted-foreground">{note}</p>}
  </div>;
}
