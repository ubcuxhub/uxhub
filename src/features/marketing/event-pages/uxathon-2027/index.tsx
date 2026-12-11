import type { EventMarketingPageProps } from "@/features/marketing/event-pages/types";

export { metadata } from "./metadata";

/**
 * The page for `/events/uxathon-2027` (see `../registry.ts`). It loads `UxathonPage` when it first
 * renders rather than importing it here, so importing this module stays plain TypeScript: the page
 * calls `next/font/google` and imports its CSS at module scope, which only Next's compiler
 * understands, and `registry.test.ts` imports every page module under Vitest.
 */
export default async function UxathonEventPage(props: EventMarketingPageProps) {
  const { default: UxathonPage } = await import("./UxathonPage");
  return <UxathonPage {...props} />;
}
