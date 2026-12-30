"use client";

import { CircleAlert, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldSet, FieldLegend, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { pricedTiers, type PricedTier } from "@/features/events/lib/tier-prices";
import { formatMembershipTypeName } from "@/features/memberships/lib/display";
import { formatDollars } from "@/lib/money";
import { priceError, tierPriceError, tierPriceFieldId } from "../../lib/event-configuration";
import { priceImpactNote, type EventPriceImpact } from "../../lib/event-price-change";
import type { EventFormState } from "./event-form-schema";

interface Props {
  state: EventFormState;
  showErrors?: boolean;
  /** Every membership; those on sale get a price field, as does any other with a saved price. */
  tiers: PricedTier[];
  /** Who already joined the event, whom a price change would reach. */
  impact?: EventPriceImpact;
  onChange: <K extends keyof EventFormState>(field: K, value: EventFormState[K]) => void;
}

export function EventPricing({ state, tiers, impact, onChange, showErrors = false }: Props) {
  const error = showErrors && state.pricing_mode === "paid" ? priceError(state.pricing_amount) : null;
  const note = impact && priceImpactNote(impact);
  const memberTiers = pricedTiers(tiers, state.tier_prices);
  return <div data-slot="card" className="@container/pricing space-y-4 rounded-xl border border-border bg-card p-5">
    <div className="space-y-0.5 border-b border-border-subtle pb-4">
      <h3 className="text-subheading">Pricing</h3>
      <p className="text-muted-foreground">{state.pricing_mode === "legacy" ? "Existing prices are preserved. Configure Free/Paid pricing to change them." : "Students pay the price for the membership they have when they check out. Anyone without an active one pays the non-member price."}</p>
    </div>
    {note && <Alert variant="neutral" icon={<Info aria-hidden strokeWidth={1.5} className="text-muted-foreground" />} className="gap-2.5 py-3.5"><AlertDescription className="text-muted-foreground">{note}</AlertDescription></Alert>}
    {state.pricing_mode === "legacy" ? <div className="space-y-3"><p>{`Non-members: ${state.regular_price ? `${formatDollars(Number(state.regular_price))} CAD` : "Not set"} · Members: ${state.member_price ? `${formatDollars(Number(state.member_price))} CAD` : "Not set"}`}</p><p className="text-small text-muted-foreground">Existing prices are preserved. Choose Free or Paid to configure the new pricing policy.</p><Button type="button" variant="outline" onClick={() => { onChange("pricing_mode", state.regular_price.trim() !== "" && Number(state.regular_price) === 0 ? "free" : "paid"); onChange("pricing_amount", state.regular_price); }}>Configure Free/Paid pricing</Button></div>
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
