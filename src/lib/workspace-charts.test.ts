import { describe, expect, it } from "vitest";
import { reportingPeriodsAscending } from "@shared/periods";
import { axisTicks, columnHeight, niceChartMax } from "./chart-scale";

describe("workspace chart timeline", () => {
  it("keeps December 2026 first and later months in order", () => {
    expect(reportingPeriodsAscending("2026-12", new Date("2026-12-21T06:00:00+05:30"))).toEqual(["2026-12"]);
    expect(reportingPeriodsAscending("2027-03", new Date("2027-03-02T06:00:00+05:30"))).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
  });

  it("does not list January through November 2026 in Product Workspace months", () => {
    const months = reportingPeriodsAscending("2027-03", new Date("2027-03-02T06:00:00+05:30"));
    expect(months[0]).toBe("2026-12");
    expect(months.some((period) => period < "2026-12")).toBe(false);
    expect(months).not.toContain("2026-11");
    expect(months).not.toContain("2026-01");
  });

  it("keeps a recorded month when neighboring summaries are missing", () => {
    const summaries = [null, { revenueMinor: 12_000_000, expenseMinor: 6_326_413, netContributionMinor: 5_673_587 }, null];
    const points = ["2026-11", "2026-12", "2027-01"].map((period, index) => {
      const record = summaries[index];
      return {
        period,
        revenueMinor: record?.revenueMinor ?? 0,
        expenseMinor: record?.expenseMinor ?? 0,
        netMinor: record?.netContributionMinor ?? 0,
        recorded: record != null,
      };
    });
    expect(points.filter((point) => point.period >= "2026-12" && point.recorded)).toEqual([
      { period: "2026-12", revenueMinor: 12_000_000, expenseMinor: 6_326_413, netMinor: 5_673_587, recorded: true },
    ]);
  });
});

describe("3D column scale", () => {
  it("keeps bar height proportional to the recorded amount", () => {
    expect(niceChartMax(12_000_000)).toBe(20_000_000);
    expect(columnHeight(10_000_000, 20_000_000, 200)).toBe(100);
    expect(columnHeight(0, 20_000_000, 200)).toBe(0);
    expect(columnHeight(5_000_000, 0, 200)).toBe(0);
  });

  it("builds evenly spaced axis ticks from zero to the ceiling", () => {
    expect(axisTicks(20_000_000)).toEqual([0, 5_000_000, 10_000_000, 15_000_000, 20_000_000]);
  });
});
