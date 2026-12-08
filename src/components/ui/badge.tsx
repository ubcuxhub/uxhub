import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A short, non-interactive state label (§3.3) or outlined tag (§3.15).
 *
 * Tones are the `variant`: `success`, `warning`, `error`, `info`, `neutral`
 * and `tag`. The shadcn names still work as aliases (`default` = `info`,
 * `secondary` = `neutral`, `destructive` = `error`, `outline` = `tag`).
 *
 * Every variant carries a 1px border (transparent unless it is a tag) so all
 * badges share one height, and callers' `border-*` tones keep working.
 * Put a lucide icon first; it is sized to 16px.
 *
 * A `span`, so it is valid inside a paragraph, a button or a label. For a tag
 * the user can take away, use `RemovableTag` below.
 */
const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-transparent text-badge [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        success: "bg-success text-success-foreground",
        warning: "bg-warning text-warning-foreground",
        error: "bg-error text-destructive",
        info: "bg-info text-info-foreground",
        neutral: "bg-muted text-muted-foreground",
        tag: "border-border bg-transparent text-foreground",
        /** @deprecated Use `info`. */
        default: "bg-info text-info-foreground",
        /** @deprecated Use `neutral`. */
        secondary: "bg-muted text-muted-foreground",
        /** @deprecated Use `error`. */
        destructive: "bg-error text-destructive",
        /** @deprecated Use `tag`. */
        outline: "border-border bg-transparent text-foreground",
      },
      size: {
        // A leading icon has built-in whitespace, so it gets less padding on
        // that side to look even with the label's side.
        default: "px-[7px] py-px has-[>svg:first-child]:pl-[5px]",
        large: "px-[11px] py-[3px] text-label has-[>svg:first-child]:pl-[9px]",
      },
    },
    defaultVariants: {
      variant: "info",
      size: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

interface RemovableTagProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  children: React.ReactNode;
  /** The remove button's accessible name, e.g. "Remove peanuts". */
  removeLabel: string;
  /**
   * Called on the remove button. The button is gone afterwards, so move focus
   * somewhere sensible (the input that adds tags).
   */
  onRemove: () => void;
  disabled?: boolean;
}

/**
 * A large `tag` badge (§3.15) the user can take away: the label wraps rather
 * than truncating, and a 20px ✕ button ends it. On coarse pointers an
 * invisible `::after` grows the button to a 44px target.
 */
function RemovableTag({
  children,
  removeLabel,
  onRemove,
  disabled,
  className,
  ...props
}: RemovableTagProps) {
  return (
    <Badge
      variant="tag"
      size="large"
      className={cn("max-w-full pr-1", className)}
      {...props}
    >
      <span className="min-w-0 break-words whitespace-normal">{children}</span>
      <button
        type="button"
        data-slot="removable-tag-remove"
        disabled={disabled}
        aria-label={removeLabel}
        onClick={onRemove}
        className="relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:focus-ring disabled:cursor-not-allowed disabled:text-disabled-foreground disabled:hover:bg-transparent pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </Badge>
  );
}

export { Badge, badgeVariants, RemovableTag };
export type { RemovableTagProps };
