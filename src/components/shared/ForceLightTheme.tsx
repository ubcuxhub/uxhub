"use client";

import { useLayoutEffect } from "react";

import {
  applyTheme,
  FORCED_LIGHT_PREVIOUS_ATTR,
  forceLightThemeScript,
  getThemeSnapshot,
  type Theme,
} from "@/lib/theme";

/**
 * Keeps a route in light mode and restores the user's theme when it unmounts.
 * Render it once in the route's layout.
 *
 * On a full page load its inline `forceLightThemeScript` runs as the HTML is
 * parsed, so the first paint is already light. On a soft navigation React
 * builds the page on the client, where an inline script never runs, so the
 * layout effect does the work instead. The script is `text/plain` when
 * rendered on the client: React warns about any executable `<script>` it
 * creates, and `suppressHydrationWarning` accepts the server's type on
 * hydration (the pattern in Next's "Preventing flash before hydration" guide).
 */
export function ForceLightTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousTheme = (root.getAttribute(FORCED_LIGHT_PREVIOUS_ATTR) ||
      getThemeSnapshot()) as Theme;

    applyTheme("light");

    return () => {
      applyTheme(previousTheme);
      root.removeAttribute(FORCED_LIGHT_PREVIOUS_ATTR);
    };
  }, []);

  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: forceLightThemeScript }}
    />
  );
}
