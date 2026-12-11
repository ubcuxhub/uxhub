import Link from "next/link";
import { FlowLink } from "@/components/shared/FlowLink";
import type { PublicEventAction } from "@/features/events/lib/public-event-action";

/**
 * The one Apply button. Every instance is identical (hero and Apply card; the nav has none): blue glass, white
 * Geist 500 16px, 44px tall, 12px radius, "Apply now →". It does what the viewer's action says: a portal
 * page (`link`), the registration flow (`checkout`), or a disabled button saying why not.
 */
export function ApplyButton({ action }: { action: PublicEventAction }) {
  const label =
    action.label === "Apply" ? (
      <>
        Apply now <i aria-hidden="true">→</i>
      </>
    ) : (
      action.label
    );
  switch (action.kind) {
    case "link":
      return (
        <Link className="btn" href={action.href}>
          {label}
        </Link>
      );
    case "checkout":
      return (
        <FlowLink className="btn" href={action.href}>
          {label}
        </FlowLink>
      );
    case "disabled":
      return (
        <button type="button" className="btn" disabled>
          {label}
        </button>
      );
  }
}
