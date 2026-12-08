"use client";

import { DatePicker } from "@/components/ui/date-picker";

import { Specimen, SpecimenGroup } from "@/app/dev/_shell/Specimen";

import { DATE, TODAY } from "./_fixtures/date-time";

function DatePickerDemo() {
  return (
    <div className="flex flex-col gap-8">
      <SpecimenGroup
        title="DatePicker"
        spec="§3.11"
        description="The popover panel on its own, as it looks when open. Today is Nov 4, 2026. DateField (see Date and time fields) wraps it for typing."
      >
        <Specimen label="DatePicker: today, selected">
          <div className="overlay-surface w-82 max-w-full rounded-2xl p-4">
            <DatePicker value={DATE} onValueChange={() => {}} today="2026-11-01" />
          </div>
        </Specimen>
        <Specimen label="DatePicker: out of range (min = today)">
          <div className="overlay-surface w-82 max-w-full rounded-2xl p-4">
            <DatePicker value={DATE} onValueChange={() => {}} today={TODAY} min={TODAY} />
          </div>
        </Specimen>
        <Specimen label="DatePicker: month and year menus (birthday)">
          <div className="overlay-surface w-82 max-w-full rounded-2xl p-4">
            <DatePicker value="2004-03-14" onValueChange={() => {}} today={TODAY} max={TODAY} captionLayout="dropdown" />
          </div>
        </Specimen>
      </SpecimenGroup>
    </div>
  );
}

export default DatePickerDemo;
