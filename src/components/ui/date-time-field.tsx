"use client"

import * as React from "react"
import { CalendarIcon, ClockIcon } from "lucide-react"

import { DatePicker } from "@/components/ui/date-picker"
import { IconButton } from "@/components/ui/icon-button"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover"
import { TimePicker } from "@/components/ui/time-picker"
import { useActiveDescendant } from "@/hooks/use-active-descendant"
import { usePacificNow } from "@/hooks/use-pacific-now"
import {
  DATE_INPUT_ERROR,
  END_TIME_ERROR,
  formatDateInput,
  formatTimeInput,
  isEndBeforeStart,
  parseDateInput,
  parseTimeInput,
  timeOptions,
  type IsoDate,
  type WallTime,
} from "@/lib/date-input"
import { cn } from "@/lib/utils"

const TIME_INPUT_ERROR = "Use a real time, like 9:00 AM."

type FieldInputProps = Omit<
  React.ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "type" | "min" | "max"
>

interface PickerFieldProps<T extends string> extends FieldInputProps {
  value: T | null
  onValueChange: (value: T | null) => void
  /**
   * Called with the message when the text can't be read (or, for an end time,
   * falls before the start), and with `null` when it clears. The caller renders
   * the message in a `FieldError`.
   */
  onValidityChange?: (error: string | null) => void
  /** Submits the ISO value through a hidden input. */
  name?: string
}

interface DateFieldProps extends PickerFieldProps<IsoDate> {
  min?: IsoDate
  max?: IsoDate
  /** Today in Pacific time. Defaults to the live clock. */
  today?: IsoDate
  /** Start with the calendar open (for the gallery). */
  defaultOpen?: boolean
  /** Month and year menus in the calendar header (see `DatePicker`). */
  captionLayout?: "label" | "dropdown"
}

interface TimeFieldProps extends PickerFieldProps<WallTime> {
  /** Event-builder start parsing: bare 7–11 AM, 12–6 PM. Defaults to legacy PM. */
  ambiguousStart?: "pm" | "daytime"
  /** End-time mode: options start after it and show durations. */
  after?: WallTime
  /** Minutes between options. Default 15. */
  stepMinutes?: number
  /** Start with the list open (for the gallery). */
  defaultOpen?: boolean
}

function mergeRefs<T>(...refs: React.Ref<T>[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<T | null>).current = node
    }
  }
}

/**
 * The text in the box and its parse error. Both reset whenever the value
 * changes from outside, so a new value never shows under an old error.
 */
function useFieldText<T extends string>(
  value: T | null,
  format: (value: T) => string
) {
  const [text, setText] = React.useState(value ? format(value) : "")
  const [parseError, setParseError] = React.useState<string | null>(null)
  const [seen, setSeen] = React.useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value ? format(value) : "")
    setParseError(null)
  }
  return { text, setText, parseError, setParseError }
}

/**
 * Whether the primary pointer is a finger. Focusing a text input there raises
 * the on-screen keyboard, so picks from a list or calendar leave it alone.
 */
function isCoarsePointer() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  )
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const tabbables = (root: ParentNode) =>
  Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (element) => element.tabIndex >= 0
  )

/**
 * The first tabbable element after `field` in the page, outside `popover`.
 * The popover is portaled to the end of `<body>`, so the browser's own Tab
 * would leave the page instead of reaching the next form field.
 */
function nextTabbableAfter(field: HTMLElement, popover: HTMLElement) {
  return tabbables(document).find(
    (element) =>
      !field.contains(element) &&
      !popover.contains(element) &&
      !!(field.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
  )
}

/** Reports each change of the error to the caller, but not the initial null. */
function useReportValidity(
  error: string | null,
  onValidityChange?: (error: string | null) => void
) {
  const reported = React.useRef<string | null>(null)
  const report = React.useEffectEvent((next: string | null) =>
    onValidityChange?.(next)
  )
  React.useEffect(() => {
    if (reported.current === error) return
    reported.current = error
    report(error)
  }, [error])
}

/** Keep browser form validation in step with the value sent by the hidden input. */
function useCommittedValidity(
  inputRef: React.RefObject<HTMLInputElement | null>,
  text: string,
  submittedValue: string,
  error: string | null,
  draftMessage: string
) {
  React.useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(
      text.trim() && !submittedValue ? error ?? draftMessage : ""
    )
  }, [inputRef, text, submittedValue, error, draftMessage])
}

function rangeError(min?: IsoDate, max?: IsoDate) {
  if (min && max) {
    return `Pick a date from ${formatDateInput(min)} to ${formatDateInput(max)}.`
  }
  if (min) return `Pick a date on or after ${formatDateInput(min)}.`
  if (max) return `Pick a date on or before ${formatDateInput(max)}.`
  return DATE_INPUT_ERROR
}

/** Where a click is: the field's own controls must not dismiss its popover. */
const isInside = (wrapper: HTMLElement | null, target: EventTarget | null, selector: string) =>
  target instanceof Element && !!wrapper?.contains(target) && !!target.closest(selector)

const inputClass = "pr-12 in-data-[density=compact]:pr-10"
const triggerClass =
  "absolute top-1/2 right-[7px] -translate-y-1/2 in-data-[density=compact]:size-6 in-data-[density=compact]:right-[3px]"

/**
 * A date field (DS `DateTimeField`, Type=Date; §3.11). Type or pick: the text is
 * read on blur and tidied to "Sat, Nov 14, 2026". The calendar button, or
 * Alt+Down in the input, opens the picker; it focuses the selected day, Enter
 * picks, and Esc closes with focus back in the input.
 */
function DateField({
  value,
  onValueChange,
  onValidityChange,
  name,
  min,
  max,
  today: todayProp,
  defaultOpen = false,
  captionLayout,
  disabled,
  className,
  placeholder = "Sat, Nov 14, 2026",
  onBlur,
  onKeyDown,
  ref,
  ...props
}: DateFieldProps) {
  const now = usePacificNow()
  const { text, setText, parseError, setParseError } = useFieldText(
    value,
    formatDateInput
  )
  const [open, setOpen] = React.useState(defaultOpen)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const wrapperRef = React.useRef<HTMLDivElement | null>(null)

  useReportValidity(parseError, onValidityChange)

  const today = (todayProp ?? (now?.date as IsoDate | undefined)) ?? localToday()
  // Text edits are a draft until blur or a picker selection commits them.
  // Never submit the previous value while that draft is visible.
  const submittedValue =
    value && !parseError && text === formatDateInput(value) ? value : ""
  useCommittedValidity(inputRef, text, submittedValue, parseError, DATE_INPUT_ERROR)

  const commit = () => {
    if (!text.trim()) {
      setParseError(null)
      if (value !== null) onValueChange(null)
      return
    }
    const parsed = parseDateInput(text, { today, min, max })
    if (!parsed) {
      // Say why: a real date outside the allowed range isn't "not a date".
      const real = parseDateInput(text, { today })
      setParseError(real ? rangeError(min, max) : DATE_INPUT_ERROR)
      return
    }
    setParseError(null)
    setText(formatDateInput(parsed))
    if (parsed !== value) onValueChange(parsed)
  }

  const pick = (date: IsoDate) => {
    setParseError(null)
    setText(formatDateInput(date))
    onValueChange(date)
    setOpen(false)
    // On a phone, focusing the input would throw up the keyboard.
    if (isCoarsePointer()) triggerRef.current?.focus()
    else inputRef.current?.focus()
  }

  // The popover sits at the end of <body>: Tab out of its last control goes on
  // to the field after this one, and Shift+Tab out of its first goes back to
  // the calendar button, as if the panel sat right after it.
  const keepTabInPage = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || event.defaultPrevented) return
    const controls = tabbables(event.currentTarget)
    const edge = event.shiftKey ? controls[0] : controls[controls.length - 1]
    if (controls.length && event.target !== edge) return
    const wrapper = wrapperRef.current
    const target = event.shiftKey
      ? triggerRef.current
      : (wrapper && nextTabbableAfter(wrapper, event.currentTarget)) ??
        triggerRef.current
    event.preventDefault()
    setOpen(false)
    target?.focus()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={wrapperRef}
          data-slot="date-field"
          className={cn("relative w-full", className)}
        >
          <Input
            {...props}
            ref={mergeRefs(inputRef, ref ?? null)}
            type="text"
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={parseError ? true : props["aria-invalid"]}
            className={inputClass}
            onChange={(event) => {
              setText(event.target.value)
              setParseError(null)
            }}
            onBlur={(event) => {
              onBlur?.(event)
              commit()
            }}
            onKeyDown={(event) => {
              onKeyDown?.(event)
              if (event.defaultPrevented) return
              if (event.key === "ArrowDown" && event.altKey) {
                event.preventDefault()
                commit()
                setOpen(true)
              } else if (event.key === "Enter") {
                event.preventDefault()
                commit()
              }
            }}
          />
          <IconButton
            ref={triggerRef}
            variant="ghost"
            label="Choose date"
            data-slot="date-time-trigger"
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            className={triggerClass}
            onClick={() => setOpen((current) => !current)}
          >
            <CalendarIcon aria-hidden />
          </IconButton>
          {name ? (
            <input type="hidden" name={name} value={submittedValue} disabled={disabled} />
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        collisionPadding={16}
        aria-label="Choose date"
        className="w-82 max-w-[calc(100vw-2rem)]"
        // The calendar focuses its own day; Radix would pick the first button.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => inputRef.current?.focus()}
        onKeyDown={keepTabInPage}
        onInteractOutside={(event) => {
          if (isInside(wrapperRef.current, event.target, "[data-slot=date-time-trigger]")) {
            event.preventDefault()
          }
        }}
      >
        <DatePicker
          value={value}
          onValueChange={pick}
          min={min}
          max={max}
          today={today}
          captionLayout={captionLayout}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  )
}

/**
 * A time field (DS `DateTimeField`, Type=Time; §3.11): an ARIA combobox over a
 * listbox of times. Focus stays in the input; Up and Down move through the list,
 * Enter accepts, Esc closes. A time with no AM/PM reads as PM, and in end-time
 * mode (`after`) takes the first match after the start.
 */
function TimeField({
  value,
  onValueChange,
  onValidityChange,
  name,
  after,
  ambiguousStart = "pm",
  stepMinutes = 15,
  defaultOpen = false,
  disabled,
  className,
  placeholder = "9:00 AM",
  onBlur,
  onKeyDown,
  ref,
  ...props
}: TimeFieldProps) {
  const { text, setText, parseError, setParseError } = useFieldText(
    value,
    formatTimeInput
  )
  const [open, setOpen] = React.useState(defaultOpen)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const wrapperRef = React.useRef<HTMLDivElement | null>(null)
  const listboxId = React.useId()

  const options = timeOptions({ after, stepMinutes })
  const { activeIndex, setActiveIndex, onKeyDown: moveActive, getOptionId } =
    useActiveDescendant(options.length, { homeEnd: false })

  const beforeStart = !!(value && after && isEndBeforeStart(value, after))
  const error = parseError ?? (beforeStart ? END_TIME_ERROR : null)
  useReportValidity(error, onValidityChange)
  // A visible draft must not submit the previous committed time.
  const submittedValue =
    value && !error && text === formatTimeInput(value) ? value : ""
  useCommittedValidity(inputRef, text, submittedValue, error, TIME_INPUT_ERROR)
  const draftTime = text.trim() ? parseTimeInput(text, { after, ambiguousStart }) : null

  const accept = (time: WallTime) => {
    setParseError(null)
    setText(formatTimeInput(time))
    if (time !== value) onValueChange(time)
  }

  const commit = () => {
    if (!text.trim()) {
      setParseError(null)
      if (value !== null) onValueChange(null)
      return
    }
    const parsed = parseTimeInput(text, { after, ambiguousStart })
    if (!parsed) {
      setParseError(TIME_INPUT_ERROR)
      return
    }
    accept(parsed)
  }

  const openList = () => {
    const parsed = text.trim() ? parseTimeInput(text, { after, ambiguousStart }) : value
    const index = parsed ? options.findIndex((o) => o.value === parsed) : -1
    setActiveIndex(index)
    setOpen(true)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={wrapperRef}
          data-slot="time-field"
          className={cn("relative w-full", className)}
        >
          <Input
            {...props}
            ref={mergeRefs(inputRef, ref ?? null)}
            type="text"
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            aria-autocomplete="none"
            aria-activedescendant={
              open && activeIndex >= 0 ? getOptionId(activeIndex) : undefined
            }
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : props["aria-invalid"]}
            className={inputClass}
            onChange={(event) => {
              const next = event.target.value
              setText(next)
              setParseError(null)
              // Follow the typing: the matching option lights up, so Enter
              // accepts what was typed.
              const parsed = next.trim() ? parseTimeInput(next, { after, ambiguousStart }) : null
              setActiveIndex(parsed ? options.findIndex((o) => o.value === parsed) : -1)
            }}
            onBlur={(event) => {
              onBlur?.(event)
              commit()
              setOpen(false)
            }}
            onKeyDown={(event) => {
              onKeyDown?.(event)
              if (event.defaultPrevented) return
              if (!open) {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault()
                  openList()
                } else if (event.key === "Enter") {
                  event.preventDefault()
                  commit()
                }
                return
              }
              moveActive(event)
              if (event.key === "Enter") {
                event.preventDefault()
                const option = options[activeIndex]
                if (option) {
                  accept(option.value)
                } else {
                  commit()
                }
                setOpen(false)
              }
            }}
          />
          <IconButton
            variant="ghost"
            label="Choose time"
            data-slot="date-time-trigger"
            aria-haspopup="listbox"
            aria-expanded={open}
            disabled={disabled}
            className={triggerClass}
            // Keep focus in the input, where the list is driven from. On a
            // phone, leave focus be: the input would raise the keyboard over
            // the list, and options are tapped instead of arrowed to.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!isCoarsePointer()) inputRef.current?.focus()
              if (open) setOpen(false)
              else openList()
            }}
          >
            <ClockIcon aria-hidden />
          </IconButton>
          {name ? (
            <input type="hidden" name={name} value={submittedValue} disabled={disabled} />
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        collisionPadding={16}
        className="w-60 max-w-[calc(100vw-2rem)] p-2"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (isInside(wrapperRef.current, event.target, "input, [data-slot=date-time-trigger]")) {
            event.preventDefault()
          }
        }}
      >
        <TimePicker
          id={listboxId}
          label={after ? "End time" : "Start time"}
          options={options}
          value={value}
          onValueChange={(time) => {
            accept(time)
            setOpen(false)
            if (!isCoarsePointer()) inputRef.current?.focus()
          }}
          activeIndex={activeIndex}
          getOptionId={getOptionId}
          scrollTarget={draftTime}
        />
      </PopoverContent>
    </Popover>
  )
}

/** A moment as its two halves. Either may be missing while it's being filled. */
interface DateTimeValue {
  date: IsoDate | null
  time: WallTime | null
}

interface DateTimeFieldProps {
  /** The date input's `id`, for a `FieldLabel`'s `htmlFor`. The time input gets `${id}-time`. */
  id?: string
  value: DateTimeValue
  onValueChange: (value: DateTimeValue) => void
  /** The date's error, else the time's, else `null`, as each half reports it. */
  onValidityChange?: (error: string | null) => void
  /** The date input's accessible name ("Start date"). Omit to let the label name it. */
  dateLabel?: string
  /** The time input's accessible name ("Start time"). */
  timeLabel?: string
  /** Earliest date (an end after its start). */
  min?: IsoDate
  /** End-time mode for the time half (an end on the start's day). */
  after?: WallTime
  /** Today in Pacific time. Defaults to the live clock. */
  today?: IsoDate
  disabled?: boolean
  className?: string
}

/**
 * One moment, as a date field and a time field (DS `DateTimeField`; §3.11):
 * side by side when the container has room (24rem), stacked below that, so it
 * fits a drawer or a phone as well as a page. Sizing follows the container,
 * not the viewport. Clear it with a label action (`FieldLabelRow`), or by
 * emptying both halves.
 */
function DateTimeField({
  id,
  value,
  onValueChange,
  onValidityChange,
  dateLabel,
  timeLabel = "Time",
  min,
  after,
  today,
  disabled,
  className,
}: DateTimeFieldProps) {
  const [dateError, setDateError] = React.useState<string | null>(null)
  const [timeError, setTimeError] = React.useState<string | null>(null)
  useReportValidity(dateError ?? timeError, onValidityChange)

  return (
    <div
      data-slot="date-time-field"
      className={cn("@container/date-time-field w-full min-w-0", className)}
    >
      <div className="grid gap-2 @sm/date-time-field:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <DateField
          id={id}
          aria-label={dateLabel}
          value={value.date}
          onValueChange={(date) => onValueChange({ ...value, date })}
          onValidityChange={setDateError}
          min={min}
          today={today}
          disabled={disabled}
        />
        <TimeField
          id={id ? `${id}-time` : undefined}
          aria-label={timeLabel}
          value={value.time}
          onValueChange={(time) => onValueChange({ ...value, time })}
          onValidityChange={setTimeError}
          after={after}
          disabled={disabled}
        />
      </div>
    </div>
  )
}

/** The browser's date, only used before the Pacific clock has hydrated. */
function localToday(): IsoDate {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` as IsoDate
}

/** A date/time pair stacks below 24rem of available space, even in a wide shell. */
function DateTimeFieldPair({ date, time, className, timeWidth = "default" }: {
  date: React.ReactNode
  time: React.ReactNode
  /** Reserve extra room for time text and the clock trigger. */
  timeWidth?: "default" | "wide"
  className?: string
}) {
  return (
    <div data-slot="date-time-field-pair" className={cn("@container/date-time-pair min-w-0 w-full", className)}>
      <div className={cn("grid min-w-0 gap-2", timeWidth === "wide" ? "@min-[24rem]/date-time-pair:grid-cols-[minmax(0,1fr)_9rem]" : "@min-[24rem]/date-time-pair:grid-cols-[minmax(0,1fr)_8rem]")}>
        <div className="min-w-0">{date}</div>
        <div className="min-w-0">{time}</div>
      </div>
    </div>
  )
}

export { DateField, DateTimeField, DateTimeFieldPair, TimeField, TIME_INPUT_ERROR }
export type { DateFieldProps, DateTimeFieldProps, DateTimeValue, TimeFieldProps }
