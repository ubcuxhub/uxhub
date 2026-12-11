import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AUTH_EMAIL_TEMPLATES,
  GENERATED_BANNER,
  renderConfirmationEmail,
  renderRecoveryEmail,
} from "./auth-templates.ts";

const templateDir = join(process.cwd(), "supabase", "templates");

describe("auth email templates", () => {
  it.each(Object.keys(AUTH_EMAIL_TEMPLATES))(
    "supabase/templates/%s matches the generated output",
    (filename) => {
      const render =
        AUTH_EMAIL_TEMPLATES[filename as keyof typeof AUTH_EMAIL_TEMPLATES];
      const onDisk = readFileSync(join(templateDir, filename), "utf-8");

      // Fails when the source changed but `pnpm email:templates` was not run.
      expect(onDisk).toBe(`${GENERATED_BANNER}\n${render()}\n`);
    }
  );

  it("links to the form's callback with a token hash, never a PKCE code", () => {
    // ConfirmationURL ends in a code exchange that fails in any browser but
    // the one that asked for the email (a mail app's built-in browser).
    expect(renderConfirmationEmail()).toContain(
      'href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email"',
    );
    expect(renderRecoveryEmail()).toContain(
      'href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery"',
    );
    for (const render of Object.values(AUTH_EMAIL_TEMPLATES)) {
      expect(render()).not.toContain("{{ .ConfirmationURL }}");
    }
  });
});
