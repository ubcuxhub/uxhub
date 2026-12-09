"use client";

import { useId, useState } from "react";

import { DateField } from "@/components/ui/date-time-field";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { FUTURE_INPUT_BIRTH_DATE, INCOMPLETE_BIRTH_DATE, latestBirthDate } from "@/lib/birth-date";
import { DATE_INPUT_ERROR, type IsoDate } from "@/lib/date-input";

export const BIRTHDAY_LABEL = "Birthday";
export const BIRTHDAY_HINT = "Only UX Hub execs see this.";

const isIsoDate = (value: string): value is IsoDate => /^\d{4}-\d{2}-\d{2}$/.test(value);

interface BirthDateInputProps {
  id?: string;
  /**
   * `YYYY-MM-DD`, "" for none, or a sentinel while the text isn't a date it
   * can keep: `INCOMPLETE_BIRTH_DATE` (unreadable) or `FUTURE_INPUT_BIRTH_DATE`.
   */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
}

/**
 * The bare birthday input: the shared `DateField` with month and year menus,
 * no later than today. Text it can't keep reports a sentinel, so the caller's
 * `validateBirthDate` refuses it with the right copy instead of keeping the
 * previous date or clearing it; fixing the text reports the date again.
 */
export function BirthDateInput({ id, value, onChange, onBlur, disabled }: BirthDateInputProps) {
  // While the text is refused the field keeps showing it, so it is handed the
  // last real date rather than a value that would reset its text.
  const [lastDate, setLastDate] = useState<IsoDate | null>(isIsoDate(value) ? value : null);
  const refused = value === INCOMPLETE_BIRTH_DATE || value === FUTURE_INPUT_BIRTH_DATE;
  const committed = refused ? lastDate : isIsoDate(value) ? value : null;
  if (!refused && committed !== lastDate) setLastDate(committed);

  return (
    <DateField
      id={id}
      value={committed}
      max={latestBirthDate() as IsoDate}
      captionLayout="dropdown"
      placeholder="Mar 14, 2004"
      disabled={disabled}
      onValueChange={(next) => onChange(next ?? "")}
      onValidityChange={(error) => {
        // A real date past `max` comes back as the field's range error.
        if (error) onChange(error === DATE_INPUT_ERROR ? INCOMPLETE_BIRTH_DATE : FUTURE_INPUT_BIRTH_DATE);
        else if (refused) onChange(lastDate ?? "");
      }}
      onBlur={() => onBlur?.()}
    />
  );
}

interface BirthdayFieldProps {
  /** As `BirthDateInput`'s: a date, "", or a refused-text sentinel. */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** Shown under the hint; the caller decides when (after blur, on submit). */
  error?: string | null;
  disabled?: boolean;
  className?: string;
}

/**
 * The member's optional birthday, the same in setup step 1 and Settings ›
 * Profile: label, date field, hint and error. Check what it holds with
 * `birthDateError` and save it through `saveBirthDateAction`, which runs the
 * same validator.
 */
export function BirthdayField({ value, onChange, onBlur, error, disabled, className }: BirthdayFieldProps) {
  const id = useId();
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id} className="items-baseline">
        {BIRTHDAY_LABEL}
        <span className="text-small font-normal text-muted-foreground">Optional</span>
      </FieldLabel>
      <BirthDateInput
        id={id}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        disabled={disabled}
      />
      <FieldDescription>{BIRTHDAY_HINT}</FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
