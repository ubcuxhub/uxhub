import { APPLY_URL } from "@/features/marketing/event-pages/uxathon-2027/lib/content";

/**
 * The one Apply button. Every instance is identical (hero and Apply card; the nav has none): blue glass, white
 * Geist 500 16px, 44px tall, 12px radius, "Apply now →".
 */
export function ApplyButton() {
  return (
    <a className="btn" href={APPLY_URL}>
      Apply now <i aria-hidden="true">→</i>
    </a>
  );
}
