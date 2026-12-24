"use client";

import { useEffect, useId, useState, useTransition } from "react";

import { Hubbo } from "@/components/shared/Hubbo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { DECISION_KINDS, DECISION_MESSAGE_LIMIT, hasMessage, type DecisionKind, type DecisionMessages } from "@/lib/decision-messages";
import { applicationEmailCopy } from "@/lib/email/application-templates";
import { descriptionText, type EventDescription } from "@/lib/event-description";
import { sendTestDecisionEmailAction } from "../../decision-email-actions";
import { RichTextEditor } from "./RichTextEditor";

const LABELS: Record<DecisionKind, string> = { accepted: "Accepted", waitlisted: "Waitlisted", rejected: "Rejected" };

/** Tests share the daily email quota with real emails, so they can't be sent back to back. */
const TEST_COOLDOWN_MS = 30_000;

interface DecisionEmailsProps {
  messages: DecisionMessages;
  eventName: string;
  eventSlug: string;
  /** The event's "Confirm by"; each real email names the applicant's own deadline. */
  confirmationDeadline: string | null;
  disabled: boolean;
  onChange: (messages: DecisionMessages) => void;
}

/**
 * The decision emails, drawn as the applicant sees them with a message box in
 * the middle. The words around it are the email's own (`applicationEmailCopy`)
 * and can't be edited.
 */
export function DecisionEmails({ messages, onChange, disabled, ...event }: DecisionEmailsProps) {
  const [kind, setKind] = useState<DecisionKind>("accepted");
  const [sending, startSending] = useTransition();
  const [coolingDown, setCoolingDown] = useState(false);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), TEST_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const sendTest = () => startSending(async () => {
    try {
      const result = await sendTestDecisionEmailAction({ kind, message: messages[kind], ...event });
      if (!result.ok) { toast.error(result.error); return; }
      toast.success(`Test email sent to ${result.sentTo}`);
      setCoolingDown(true);
    } catch {
      toast.error("Couldn’t send the test email. Try again.");
    }
  });

  return <Card className="gap-4 py-5">
    <CardHeader className="px-5"><CardTitle>Decision emails</CardTitle><CardDescription>Applicants get one of these when their decision is released. You can add a message to each. Changes only affect emails that haven’t been sent yet.</CardDescription></CardHeader>
    <CardContent className="px-5">
      <Tabs value={kind} onValueChange={value => setKind(value as DecisionKind)}>
        <TabsList aria-label="Decision">{DECISION_KINDS.map(option => <TabsTrigger key={option} value={option}>{LABELS[option]}</TabsTrigger>)}</TabsList>
        {DECISION_KINDS.map(option => <TabsContent key={option} value={option} className="mt-4">
          <DecisionEmail kind={option} message={messages[option]} disabled={disabled} onChange={message => onChange({ ...messages, [option]: message })} {...event} />
        </TabsContent>)}
      </Tabs>
      <div className="mt-4 flex justify-end">
        <Button type="button" size="sm" variant="outline" loading={sending} disabled={disabled || coolingDown} onClick={sendTest}>{coolingDown ? "Test sent" : "Send test to me"}</Button>
      </div>
    </CardContent>
  </Card>;
}

function DecisionEmail({ kind, message, eventName, confirmationDeadline, disabled, onChange }: {
  kind: DecisionKind;
  message: EventDescription | null;
  eventName: string;
  confirmationDeadline: string | null;
  disabled: boolean;
  onChange: (message: EventDescription | null) => void;
}) {
  const uid = useId();
  // What is in the box, blank lines and all; the form only hears of a message
  // with words in it, so clearing the box is the same as never writing one.
  const [draft, setDraft] = useState(message);
  const text = draft ? descriptionText(draft) : "";
  const copy = applicationEmailCopy({
    kind,
    firstName: "Maya",
    eventName: eventName.trim() || "Untitled event",
    offerExpiresAt: kind === "accepted" ? confirmationDeadline : null,
    hasCustomMessage: hasMessage(message),
  });

  return <div className="space-y-3">
    <p className="text-small text-muted-foreground">Subject: <span className="text-foreground">{copy.subject}</span></p>
    <div className="rounded-xl border border-border bg-section p-3 sm:p-6">
      <div className="mx-auto max-w-140 space-y-4 rounded-xl bg-card p-5 sm:p-8">
        {copy.hubbo && <Hubbo emotion={copy.hubbo} className="mx-auto" />}
        <p className="text-subheading break-words">{copy.heading}</p>
        <p className="break-words text-muted-foreground">{copy.intro}</p>
        <Field validationKey={`decision-message-${kind}`}>
          <div className="flex justify-between gap-3"><FieldLabel id={`${uid}-label`} className="text-small font-medium">Your message (optional)</FieldLabel><span id={`${uid}-count`} className="shrink-0 text-caption text-muted-foreground">{text.length.toLocaleString("en-CA")} / {DECISION_MESSAGE_LIMIT.toLocaleString("en-CA")}</span></div>
          <RichTextEditor
            id={`decision-message-${kind}`}
            value={text}
            rich={draft}
            disabled={disabled}
            className="min-h-24"
            placeholder={kind === "accepted" ? "E.g. What to bring, or a link to join the Discord" : "E.g. Other ways to get involved"}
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
    {kind === "accepted" && <p className="text-small text-muted-foreground">Each email shows the applicant’s own deadline.</p>}
    {kind === "rejected" && <p className="text-small text-muted-foreground">Your message replaces the closing paragraph.</p>}
  </div>;
}
