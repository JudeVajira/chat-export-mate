import { describe, expect, it } from "vitest";
import { daysInRange, describeDays, isWithinDays, nextDay, parseDay, rollDateRange } from "./dateRange";

describe("date ranges", () => {
  it("covers whole months and years, across year ends and leap years", () => {
    expect(daysInRange("all")).toEqual({ startDate: "", endDate: "" });
    expect(daysInRange("thisMonth", new Date(2028, 1, 10))).toEqual({
      startDate: "2028-02-01",
      endDate: "2028-02-29",
    });
    expect(daysInRange("lastMonth", new Date(2026, 0, 31))).toEqual({
      startDate: "2025-12-01",
      endDate: "2025-12-31",
    });
    expect(daysInRange("thisYear", new Date(2026, 11, 23))).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-12-31",
    });
  });

  it("works named ranges out again but leaves exact dates alone", () => {
    const old = { startDate: "2020-01-01", endDate: "2020-01-31" };
    const now = new Date(2026, 11, 23);

    expect(rollDateRange({ dateRange: "lastMonth", ...old }, now)).toEqual({
      dateRange: "lastMonth",
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
    expect(rollDateRange({ dateRange: "custom", ...old }, now)).toEqual({ dateRange: "custom", ...old });
  });

  it("includes the whole of the first and last day", () => {
    const november = { startDate: "2026-11-01", endDate: "2026-11-30" };

    expect(isWithinDays(new Date(2026, 10, 1, 0, 0), november)).toBe(true);
    expect(isWithinDays(new Date(2026, 10, 30, 23, 59), november)).toBe(true);
    expect(isWithinDays(new Date(2026, 11, 1, 0, 0), november)).toBe(false);
    expect(isWithinDays(new Date(2026, 11, 1), {})).toBe(true);
  });

  it("rejects days that don't exist", () => {
    expect(parseDay("2026-02-28")).toEqual(new Date(2026, 1, 28));
    expect(parseDay("2026-02-31")).toBeNull();
    expect(parseDay("28/02/2026")).toBeNull();
    expect(parseDay("")).toBeNull();
  });

  it("finds the following day", () => {
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(nextDay("")).toBe("");
    expect(nextDay(undefined)).toBeUndefined();
  });

  it("describes the days in words", () => {
    expect(describeDays({}, "en-GB")).toBe("All dates");
    expect(describeDays({ startDate: "2026-11-01" }, "en-GB")).toBe("From 1 Nov 2026");
    expect(describeDays({ endDate: "2026-11-30" }, "en-GB")).toBe("Up to 30 Nov 2026");
    expect(describeDays({ startDate: "2026-11-30", endDate: "2026-11-01" }, "en-GB")).toBe(
      "Check the dates",
    );
    expect(describeDays({ startDate: "2026-11-01", endDate: "2026-11-30" }, "en-GB")).toMatch(
      /^1\s?–\s?30 Nov 2026$/u,
    );
  });
});
