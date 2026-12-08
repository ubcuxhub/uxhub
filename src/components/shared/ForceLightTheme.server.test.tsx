// @vitest-environment node

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { forceLightThemeScript } from "@/lib/theme";

import { ForceLightTheme } from "./ForceLightTheme";

describe("ForceLightTheme on the server", () => {
  it("emits its script as runnable JavaScript, so the first paint is light", () => {
    const html = renderToString(<ForceLightTheme />);
    expect(html).toContain('<script type="text/javascript">');
    expect(html).toContain(forceLightThemeScript);
  });
});
