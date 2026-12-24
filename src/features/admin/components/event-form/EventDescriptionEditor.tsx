"use client";

import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel, FieldDescription, FieldError } from "@/components/ui/field";
import { LONG_OVERVIEW_LIMIT, plainDescription, type EventDescription as RichDescription } from "@/lib/event-description";
import { characterCount, clampCharacters, SHORT_OVERVIEW_MAX_LENGTH } from "../../lib/event-overview";
import { RichTextEditor } from "./RichTextEditor";

export function EventDescriptionEditor({ short, value, rich, disabled, onChange, validationManaged = false }: {
  short: string; value: string; rich: RichDescription | null; disabled: boolean; validationManaged?: boolean;
  onChange: (short: string, text: string, rich: RichDescription) => void;
}) {
  const error = value.length > LONG_OVERVIEW_LIMIT ? "Long overview must be 3,000 characters or fewer." : null;
  return <div data-slot="card" className="space-y-4 rounded-xl border border-border bg-card p-5">
    <Field validationKey="short-overview">
      <div className="flex justify-between gap-3"><FieldLabel className="text-small font-medium" htmlFor="short-overview">Short overview</FieldLabel><span id="short-count" className="text-caption text-muted-foreground">{characterCount(short)} / {SHORT_OVERVIEW_MAX_LENGTH}</span></div>
      <Textarea id="short-overview" placeholder="One short line. E.g. Portfolio feedback from industry designers" disabled={disabled} value={short} aria-describedby="short-count" onChange={e => onChange(clampCharacters(e.target.value, SHORT_OVERVIEW_MAX_LENGTH), value, rich ?? plainDescription(value))} />
    </Field>
    <Field validationKey="long-overview">
      <div className="flex justify-between gap-3"><FieldLabel className="text-small font-medium" id="long-label">Long overview</FieldLabel><span id="long-count" className="text-caption text-muted-foreground">{value.length} / 3,000</span></div>
      <RichTextEditor id="long-overview" value={value} rich={rich} disabled={disabled} placeholder="Who it’s for, what happens and what to bring. A few short paragraphs work best." labelledBy="long-label" describedBy={`long-count long-hint${error && !validationManaged ? " long-error" : ""}`} invalid={!!error} onChange={(text, content) => onChange(short, text, content)} />
      <FieldDescription id="long-hint">Shown on the portal event page and the hosted marketing page.</FieldDescription>
      {error && !validationManaged && <FieldError id="long-error">{error}</FieldError>}
    </Field>
  </div>;
}
