"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";

import { FlowLink } from "@/components/shared/FlowLink";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatDollars } from "@/lib/money";
import type { MembershipTypeRow, UserType } from "@/lib/supabase/models";
import { withReturnTo } from "@/lib/auth/paths";
import { membershipDetailsPath } from "@/features/memberships/lib/policy";

export function MembershipPlans({
  membershipTiers,
  returnTo,
  userType,
}: {
  membershipTiers: MembershipTypeRow[];
  returnTo?: string;
  userType: UserType;
}) {
  const router = useRouter();
  const uid = useId();
  const headingId = `${uid}-heading`;
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const continueToCheckout = () => {
    if (!selectedSlug) return;
    router.replace(
      withReturnTo(
        `/portal/membership/${selectedSlug}/checkout`,
        returnTo ?? "/portal",
      ),
    );
  };

  return (
    <div className="flex min-h-full flex-col">
      <div>
        <h1 id={headingId} className="text-h2">Choose your membership</h1>
        <p className="mt-2 text-small text-muted-foreground">
          Select the option that works best for you.
        </p>
      </div>

      <RadioGroup
        aria-labelledby={headingId}
        value={selectedSlug ?? ""}
        onValueChange={setSelectedSlug}
        className="mt-8"
      >
        {membershipTiers.map((tier) => {
          const id = `${uid}-${tier.slug}`;
          return (
            <FieldLabel key={tier.id} htmlFor={id}>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>{tier.name}</FieldTitle>
                  <span className="text-h2 text-primary">{formatDollars(tier.price)}</span>
                  {tier.description ? (
                    <FieldDescription>{tier.description}</FieldDescription>
                  ) : null}
                </FieldContent>
                <RadioGroupItem value={tier.slug} id={id} />
              </Field>
            </FieldLabel>
          );
        })}
      </RadioGroup>

      <div className="mt-auto flex justify-between gap-4 pt-8">
        <Button asChild variant="outline">
          <FlowLink
            href={withReturnTo(
              membershipDetailsPath(userType),
              returnTo ?? "/portal",
            )}
            replace
          >
            Back
          </FlowLink>
        </Button>
        <Button disabled={!selectedSlug} onClick={continueToCheckout}>
          Next
        </Button>
      </div>
    </div>
  );
}
