// @vitest-environment node

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PRE_PAINT_SCRIPT } from "@/features/marketing/event-pages/uxathon-2027/lib/loader-markup";

import { Loader } from "./Loader";

describe("Loader on the server", () => {
  it("renders the loader and a runnable pre-paint script, so a full load opens on the intro", () => {
    const html = renderToString(<Loader finalDate="Jan 9–10, 2027" />);
    expect(html).toContain('id="loader"');
    expect(html).toContain('<script type="text/javascript">');
    expect(html).toContain(PRE_PAINT_SCRIPT);
  });

  it("plays on every visit: nothing remembers that it was seen", () => {
    expect(PRE_PAINT_SCRIPT).not.toMatch(/sessionStorage|localStorage|remove\(/);
  });
});
