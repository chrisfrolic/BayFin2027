import { describe, expect, it } from "vitest";
import { carriedRecordId, carriedTransactionDate, infrastructureToCarry } from "./open-month";
import { FIRST_REPORTING_PERIOD, latestReportingPeriod, openPeriodsEnding, reportingPeriods, reportingPeriodsAscending, resolveReportingPeriod } from "./periods";

describe("reporting months", () => {
  const december = new Date("2026-12-21T06:00:00+05:30");
  const january = new Date("2027-01-01T00:20:00+05:30");

  it("lists only December 2026 until the next calendar month begins", () => {
    expect(reportingPeriods(december)).toEqual([FIRST_REPORTING_PERIOD]);
    expect(latestReportingPeriod(december)).toBe("2026-12");
    expect(reportingPeriods(january)).toEqual(["2027-01", "2026-12"]);
  });

  it("selects the latest month when a new month opens, and keeps a chosen open month afterward", () => {
    expect(resolveReportingPeriod("2026-11", null, december)).toEqual({ period: "2026-12", seenLatest: "2026-12" });
    expect(resolveReportingPeriod("2026-12", "2026-12", january)).toEqual({ period: "2027-01", seenLatest: "2027-01" });
    expect(resolveReportingPeriod("2026-12", "2027-01", january)).toEqual({ period: "2026-12", seenLatest: "2027-01" });
  });

  it("keeps trend months inside the open reporting window", () => {
    expect(openPeriodsEnding("2026-12", 6)).toEqual(["2026-12"]);
  });

  it("lists the combined trend from December 2026 in ascending order", () => {
    expect(reportingPeriodsAscending("2026-12", december)).toEqual(["2026-12"]);
    expect(reportingPeriodsAscending("2027-03", new Date("2027-03-15T06:00:00+05:30"))).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(reportingPeriodsAscending("2026-11", december)).toEqual(["2026-12"]);
  });
});

describe("infrastructure carry", () => {
  it("copies a posted bill once and skips a bill already in the target month", () => {
    const previous = [
      { id: "aws", status: "posted", name: "AWS", infraCategory: "aws", vendor: "Amazon" },
      { id: "old", status: "void", name: "Old host", infraCategory: "hosting", vendor: "" },
    ];
    expect(infrastructureToCarry(previous, [], "2027-01").map((item) => item.id)).toEqual(["aws"]);
    expect(infrastructureToCarry(previous, [{ id: carriedRecordId("aws", "2027-01"), status: "posted", name: "AWS", infraCategory: "aws", vendor: "Amazon" }], "2027-01")).toEqual([]);
    expect(infrastructureToCarry(previous, [{ id: "manual", status: "posted", name: "AWS", infraCategory: "aws", vendor: "Amazon" }], "2027-01")).toEqual([]);
    expect(carriedTransactionDate("2026-12-31", "2027-02")).toBe("2027-02-28");
  });
});
