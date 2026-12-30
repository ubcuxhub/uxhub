"use client";

import { CircleAlert, Lock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldSet, FieldLegend, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { memberPriceFor, parseTierPrices, pricedTiers, type MemberPricedEvent, type PricedTier } from "@/features/events/lib/tier-prices";
import { formatMembershipTypeName } from "@/features/memberships/lib/display";
import { formatDollars } from "@/lib/money";
import { priceError, tierPriceError, tierPriceFieldId } from "../../lib/event-configuration";
import type { EventFormState } from "./event-form-schema";

interface Props {
  state: EventFormState;
  locked: boolean;
  showErrors?: boolean;
  /** Every membership; those on sale get a price field, as does any other with a saved price. */
  tiers: PricedTier[];
  /** The event's prices as saved, once it has them. */
  savedPrices?: MemberPricedEvent;
  onChange: <K extends keyof EventFormState>(field: K, value: EventFormState[K]) => void;
}

/** "Non-members: $10.00 CAD · Members: $0.00 CAD", naming each membership when they pay different prices. */
function savedPricesSummary(event: MemberPricedEvent, tiers: PricedTier[]) {
  const cad = (amount: number | null) => `${formatDollars(Number(amount))} CAD`;
  const members = pricedTiers(tiers, parseTierPrices(event.tier_prices))
    .map(tier => ({ name: formatMembershipTypeName(tier.name), price: memberPriceFor(event, tier.id) }));
  const uniform = new Set(members.map(member => member.price)).size < 2;
  return [
    `Non-members: ${cad(event.regular_price)}`,
    ...(uniform ? [`Members: ${cad(members[0]?.price ?? event.member_price)}`] : members.map(member => `${member.name}: ${cad(member.price)}`)),
  ].join(" · ");
}

export function EventPricing({ state, locked, tiers, savedPrices, onChange, showErrors = false }: Props) {
  const error = showErrors && state.pricing_mode === "paid" ? priceError(state.pricing_amount) : null;
  const summary = savedPrices && savedPricesSummary(savedPrices, tiers);
  const memberTiers = pricedTiers(tiers, state.tier_prices);
  return <div data-slot="card" className="@container/pricing space-y-4 rounded-xl border border-border bg-card p-5">
    <div className="space-y-0.5 border-b border-border-subtle pb-4">
      <h3 className="text-subheading">Pricing</h3>
      <p className="text-muted-foreground">{state.pricing_mode === "legacy" ? "Existing prices are preserved. Configure Free/Paid pricing before registrations begin." : "Students pay the price for the membership they have when they check out. Anyone without an active one pays the non-member price."}</p>
    </div>
    {locked ? <Alert variant="neutral" aria-label="Pricing is locked" icon={<Lock aria-hidden strokeWidth={1.5} className="text-muted-foreground" />} className="gap-2.5 py-3.5">
      <AlertTitle className="font-semibold">{summary}</AlertTitle>
      <AlertDescription className="mt-0.5 text-muted-foreground">Locked because registrations or payments exist. A new price would treat people differently for the same event.</AlertDescription>
      {state.pricing_mode !== "legacy" && <p className="mt-2 text-small text-muted-foreground">Saved configuration: {state.pricing_mode === "free" ? "Free" : `${formatDollars(Number(state.pricing_amount))} CAD for non-members`}.</p>}
    </Alert>
      : state.pricing_mode === "legacy" ? <div className="space-y-3"><p>{summary || `Non-members: ${state.regular_price ? `${formatDollars(Number(state.regular_price))} CAD` : "Not set"} · Members: ${state.member_price ? `${formatDollars(Number(state.member_price))} CAD` : "Not set"}`}</p><p className="text-small text-muted-foreground">Existing prices are preserved. Choose Free or Paid to configure the new pricing policy.</p><Button type="button" variant="outline" onClick={() => { onChange("pricing_mode", state.regular_price.trim() !== "" && Number(state.regular_price) === 0 ? "free" : "paid"); onChange("pricing_amount", state.regular_price); }}>Configure Free/Paid pricing</Button></div>
      : <>
        <FieldSet className="gap-4">
          <FieldLegend className="sr-only">Ticket pricing</FieldLegend>
          <RadioGroup aria-label="Ticket pricing" value={state.pricing_mode} onValueChange={value => onChange("pricing_mode", value as "free" | "paid")} className="grid gap-4 @min-[34rem]/pricing:grid-cols-2">
            {[{ value: "free", title: "Free", note: "No ticket price." }, { value: "paid", title: "Paid", note: "Set what non-members and members pay." }].map(option => <FieldLabel key={option.value} htmlFor={`pricing-${option.value}`} className="has-[>[data-slot=field]]:rounded-lg [&>*]:data-[slot=field]:p-3"><Field orientation="horizontal"><RadioGroupItem id={`pricing-${option.value}`} value={option.value} className="mt-0.5" /><FieldContent><FieldTitle>{option.title}</FieldTitle><FieldDescription>{option.note}</FieldDescription></FieldContent></Field></FieldLabel>)}
          </RadioGroup>
        </FieldSet>
        {state.pricing_mode === "paid" && <><Field data-invalid={!!error || undefined} className="@min-[34rem]/pricing:max-w-[calc(50%-8px)]"><FieldLabel htmlFor="configured-price">Non-member price (CAD)</FieldLabel><Input id="configured-price" className="min-h-11 sm:min-h-10" type="text" inputMode="decimal" placeholder="E.g. 10.00" value={state.pricing_amount} onChange={event => onChange("pricing_amount", event.target.value)} /><FieldDescription>Use up to two decimal places.</FieldDescription>{error && <FieldError><span className="flex items-start gap-1.5"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{error}</span></FieldError>}</Field>
        {memberTiers.length > 0 && <FieldSet className="gap-3">
          <FieldLegend variant="label" className="mb-1">Member prices (CAD)</FieldLegend>
          <FieldDescription>Enter 0 to let a membership in free.</FieldDescription>
          <div className="grid gap-4 @min-[34rem]/pricing:grid-cols-2">
            {memberTiers.map(tier => {
              const id = tierPriceFieldId(tier.id);
              const value = state.tier_prices[tier.id] ?? "0.00";
              const tierError = showErrors ? tierPriceError(value, state.pricing_amount) : null;
              return <Field key={tier.id} data-invalid={!!tierError || undefined}><FieldLabel htmlFor={id}>{formatMembershipTypeName(tier.name)}{!tier.active && " (inactive)"}</FieldLabel><Input id={id} className="min-h-11 sm:min-h-10" type="text" inputMode="decimal" value={value} onChange={event => onChange("tier_prices", { ...state.tier_prices, [tier.id]: event.target.value })} />{tierError && <FieldError><span className="flex items-start gap-1.5"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{tierError}</span></FieldError>}</Field>;
            })}
          </div>
        </FieldSet>}</>}
      </>}
  </div>;
}
