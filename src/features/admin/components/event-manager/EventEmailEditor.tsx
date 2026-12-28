"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Hubbo } from "@/components/shared/Hubbo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useNavigationGuard } from "@/hooks/use-navigation-guard";
import { DECISION_MESSAGE_LIMIT, hasMessage, isMessageTooLong, type DecisionKind } from "@/lib/decision-messages";
import { applicationEmailCopy } from "@/lib/email/application-templates";
import { descriptionText, type EventDescription } from "@/lib/event-description";
import { cn } from "@/lib/utils";
import type { EventEmailMessage } from "../../lib/event-emails";
import { RichTextEditor } from "../event-form/RichTextEditor";
import type { EventEmailsClient } from "./event-emails-client";

/** What the preview and a test email say about the event. */
export interface EventEmailContext {
  name: string;
  slug: string;
  /** The event's "Confirm by"; each real email names the applicant's own deadline. */
  confirmationDeadline: string | null;
}

export interface EventEmailEditorProps {
  eventId: string;
  event: EventEmailContext;
  email: DecisionKind;
  /** The email's name in the list. */
  title: string;
  loaded: EventEmailMessage;
  client: EventEmailsClient;
  test: { sending: boolean; coolingDown: boolean; send: (email: DecisionKind, message: EventDescription | null) => void };
  onClose: () => void;
}

/** One email with a message box in it, saved on its own and live at once. Mount it to open it. */
export function EventEmailEditor({ eventId, event, email, title, loaded: latest, client, test, onClose }: EventEmailEditorProps) {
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
              <EmailPreview email={email} event={event} initial={loaded.message} message={message} disabled={saving} onChange={setMessage} />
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
 * The email as the applicant sees it, with a message box in the middle. The
 * words around it are the email's own (`applicationEmailCopy`) and can't be
 * edited.
 */
function EmailPreview({ email, event, initial, message, disabled, onChange }: {
  email: DecisionKind;
  event: EventEmailContext;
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
  const copy = applicationEmailCopy({
    kind: email,
    firstName: "Maya",
    eventName: event.name.trim() || "Untitled event",
    offerExpiresAt: email === "accepted" ? event.confirmationDeadline : null,
    hasCustomMessage: hasMessage(message),
  });

  return <div className="space-y-3">
    <p className="text-small break-words text-muted-foreground">Subject: <span className="text-foreground">{copy.subject}</span></p>
    <div className="rounded-xl border border-border bg-section p-3 sm:p-6">
      <div className="mx-auto max-w-140 space-y-4 rounded-xl bg-card p-5 sm:p-8">
        {copy.hubbo && <Hubbo emotion={copy.hubbo} className="mx-auto" />}
        <p className="text-subheading break-words">{copy.heading}</p>
        <p className="break-words text-muted-foreground">{copy.intro}</p>
        <Field>
          <div className="flex justify-between gap-3"><FieldLabel id={`${uid}-label`} className="text-small font-medium">Your message (optional)</FieldLabel><span id={`${uid}-count`} className="shrink-0 text-caption text-muted-foreground">{text.length.toLocaleString("en-CA")} / {DECISION_MESSAGE_LIMIT.toLocaleString("en-CA")}</span></div>
          <RichTextEditor
            id={`${uid}-message`}
            value={text}
            rich={draft}
            disabled={disabled}
            className="min-h-24"
            placeholder={email === "accepted" ? "E.g. What to bring, or a link to join the Discord" : "E.g. Other ways to get involved"}
            labelledBy={`${uid}-label`}
            describedBy={`${uid}-count`}
            invalid={text.length > DECISION_MESSAGE_LIMIT}
            onChange={(_text, rich) => { setDraft(rich); onChange(hasMessage(rich) ? rich : null); }}
          />
        </Field>
        {copy.paragraphs.map(paragraph => <p key={paragraph} className="text-muted-foreground">{paragraph}</p>)}
        {/* A picture of the email's button, so it isn't one here. */}
        {copy.button && <span className="inline-block rounded-md bg-foreground px-6 py-3 text-button text-background">{copy.button}</span>}
        <p className="pt-2 text-caption text-muted-foreground">UBC UX Hub</p>
      </div>
    </div>
    {email === "accepted" && <p className="text-small text-muted-foreground">Each email shows the applicant’s own deadline.</p>}
    {email === "rejected" && <p className="text-small text-muted-foreground">Your message replaces the closing paragraph.</p>}
  </div>;
}
