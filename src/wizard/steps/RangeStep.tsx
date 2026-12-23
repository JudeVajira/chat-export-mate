import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { daysInRange, describeDays, parseDay } from "../../domain/exporter/dateRange";
import type { DateRange, ExportOptions } from "../../domain/exporter/types";
import { Choice, ChoiceGroup } from "../../ui/Choice";
import { leave, settle } from "../../ui/motion";
import { rangeNames } from "../steps";

const ranges = Object.keys(rangeNames) as Array<Exclude<DateRange, "custom">>;

export function RangeStep({
  canFilterPeople,
  options,
  update,
}: {
  canFilterPeople: boolean;
  options: ExportOptions;
  update: (changes: Partial<ExportOptions>) => void;
}) {
  const custom = options.dateRange === "custom";

  return (
    <>
      <ChoiceGroup label="Dates">
        {ranges.map((range) => {
          const days = daysInRange(range);
          return (
            <Choice
              aside={range === "all" ? null : describeDays(days)}
              checked={options.dateRange === range}
              key={range}
              name="range"
              onChoose={() => update({ dateRange: range, ...days })}
            >
              {rangeNames[range]}
            </Choice>
          );
        })}
        <Choice
          aside={custom && (options.startDate || options.endDate) ? describeDays(options) : null}
          checked={custom}
          name="range"
          onChoose={() => update({ dateRange: "custom" })}
        >
          Choose dates
        </Choice>
      </ChoiceGroup>

      <AnimatePresence initial={false}>
        {custom ? (
          <m.div
            animate={{ height: "auto", opacity: 1, transition: settle }}
            className="follow-up"
            exit={{ height: 0, opacity: 0, transition: leave }}
            initial={{ height: 0, opacity: 0 }}
            key="days"
          >
            <div className="field-pair">
              <label className="field">
                <span>First day</span>
                <input
                  max={parseDay(options.endDate) ? options.endDate : undefined}
                  onChange={(event) => update({ startDate: event.currentTarget.value })}
                  type="date"
                  value={options.startDate}
                />
              </label>
              <label className="field">
                <span>Last day, included</span>
                <input
                  min={parseDay(options.startDate) ? options.startDate : undefined}
                  onChange={(event) => update({ endDate: event.currentTarget.value })}
                  type="date"
                  value={options.endDate}
                />
              </label>
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>

      {canFilterPeople ? (
        <label className="field">
          <span>Only conversations with (optional)</span>
          <input
            autoComplete="off"
            onChange={(event) => update({ conversationFilter: event.currentTarget.value })}
            placeholder="Name, phone number or email"
            value={options.conversationFilter}
          />
        </label>
      ) : null}
    </>
  );
}
