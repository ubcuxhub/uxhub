"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { Hubbo } from "@/components/shared/Hubbo";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { withDeadline } from "@/lib/async/deadline";
import { NAVIGATED, useGuardedSubmit } from "@/hooks/use-guarded-submit";
import { createClient } from "@/lib/supabase/client";

import {
  AUTH_ACTION_ERRORS,
  INVALID_EMAIL_MESSAGE,
  getAuthActionErrorMessage,
  isPlausibleEmail,
} from "../auth-errors";
import type { ExpiredLinkType } from "../link-expired";
import {
  getPendingEmailServerSnapshot,
  getPendingEmailSnapshot,
  setPendingEmail,
  subscribePendingEmail,
} from "../pending-email";
import {
  getResendCooldownMessage,
  getResendCooldownSeconds,
} from "../resend-email-cooldown";
import { AuthMessage } from "./AuthMessage";

const DESTINATION: Record<ExpiredLinkType, string> = {
  verify: "/auth/verify-email",
  reset: "/auth/check-email",
};

/**
 * Shown when a confirmation or recovery link can no longer be used. The
 * address is only known in the browser that asked for the email (session
 * storage); anywhere else the screen asks for it.
 */
export function LinkExpiredMessage({
  type,
  nextPath = "/portal",
}: {
  type: ExpiredLinkType;
  nextPath?: string;
}) {
  const router = useRouter();
  const pendingEmail = useSyncExternalStore(
    subscribePendingEmail,
    getPendingEmailSnapshot,
    getPendingEmailServerSnapshot,
  );
  const [typedEmail, setTypedEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { pending: isSending, run } = useGuardedSubmit(() =>
    setError("The email was sent, but the next page did not load. Check your inbox."),
  );

  const knownEmail = pendingEmail;
  const email = (knownEmail || typedEmail).trim().toLowerCase();
  const destination = DESTINATION[type];

  const send = async () => {
    setError(null);

    try {
      const supabase = createClient();
      const callback = `${window.location.origin}/auth/callback`;

      const { error: sendError } = await withDeadline(
        async () => {
          if (type === "verify") {
            const { error } = await supabase.auth.resend({
              type: "signup",
              email,
              options: {
                emailRedirectTo: `${callback}?next=${encodeURIComponent(nextPath)}`,
              },
            });
            return { error };
          }
          const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${callback}?next=${encodeURIComponent("/auth/update-password")}`,
          });
          return { error };
        },
        { operation: "Link resend" },
      );

      if (sendError) throw sendError;

      setPendingEmail(email);
      router.push(
        type === "verify"
          ? `${destination}?next=${encodeURIComponent(nextPath)}`
          : destination,
      );
      return NAVIGATED;
    } catch (sendError: unknown) {
      const cooldown = getResendCooldownSeconds(sendError);
      setError(
        cooldown !== null
          ? getResendCooldownMessage(cooldown)
          : getAuthActionErrorMessage(sendError, AUTH_ACTION_ERRORS.resend),
      );
    }
  };

  const handleSend = (event: React.FormEvent) => {
    event.preventDefault();

    if (!isPlausibleEmail(email)) {
      setError(INVALID_EMAIL_MESSAGE);
      return;
    }

    void run(send);
  };

  const emailField = knownEmail ? null : (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor="email">Email</FieldLabel>
      <Input
        id="email"
        type="email"
        autoComplete="email"
        placeholder="name@example.com"
        aria-invalid={error ? true : undefined}
        value={typedEmail}
        onChange={(event) => setTypedEmail(event.target.value)}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
  const knownEmailError = knownEmail && error ? <FieldError>{error}</FieldError> : null;

  // A confirmation link that "expired" has usually been used already, which
  // confirmed the email, so a new link would do nothing: signing in comes
  // first. Supabase reports a used link and an expired one the same way.
  if (type === "verify") {
    const loginHref =
      nextPath === "/portal"
        ? "/auth/login"
        : `/auth/login?next=${encodeURIComponent(nextPath)}`;

    return (
      <AuthMessage
        title="This link no longer works"
        illustration={<Hubbo emotion="thinking" size="hero" className="h-50" />}
        description={
          knownEmail ? (
            <>
              If you&rsquo;ve already confirmed your email, sign in. If not, we
              can send a new link to{" "}
              <strong className="font-medium text-foreground">{knownEmail}</strong>
              .
            </>
          ) : (
            <>
              If you&rsquo;ve already confirmed your email, sign in. If not,
              enter your email and we&rsquo;ll send a new link.
            </>
          )
        }
      >
        <div className="flex w-full flex-col gap-3">
          <Button asChild className="w-full">
            <Link href={loginHref}>Sign in</Link>
          </Button>
          <form onSubmit={handleSend} noValidate className="flex w-full flex-col gap-3">
            {emailField}
            {knownEmailError}
            <Button type="submit" variant="outline" className="w-full" loading={isSending}>
              Send new link
            </Button>
          </form>
        </div>
      </AuthMessage>
    );
  }

  return (
    <AuthMessage
      title="This link has expired"
      illustration={<Hubbo emotion="thinking" size="hero" className="h-50" />}
      description={
        knownEmail ? (
          <>
            Reset links only work for a short time. Send a new one to{" "}
            <strong className="font-medium text-foreground">{knownEmail}</strong>
            .
          </>
        ) : (
          <>
            Reset links only work for a short time. Enter your email and
            we&rsquo;ll send a new one.
          </>
        )
      }
    >
      <form onSubmit={handleSend} noValidate className="flex w-full flex-col gap-3">
        {emailField}
        {knownEmailError}

        <Button asChild variant="outline" className="w-full">
          <Link href="/auth/login">Back to sign in</Link>
        </Button>
        <Button type="submit" className="w-full" loading={isSending}>
          Send new link
        </Button>
      </form>
    </AuthMessage>
  );
}
