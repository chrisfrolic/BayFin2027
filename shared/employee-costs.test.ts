import { describe, expect, it } from "vitest";
import { prepareAllocation } from "./finance";
import { allocationSliceForProduct, buildEmployeeCostLines, commonCostLineDesignation, commonEmployeeGroupName, commonEmployeeTeamId, compareEmployeeCostNames, employeeAllocatedToProduct, employeeCostLineBody, visibleEmployeeCostDesignation } from "./employee-costs";
import type { EmployeeAllocation } from "./types";

const employee = {
  id: "emp-01",
  employeeCode: "TB-001",
  name: "Asha Raman",
  designation: "Product Engineer",
  team: "Engineering",
  employmentStatus: "active" as const,
};

describe("employee cost shares", () => {
  it("stores each product share without the employee total or other products", () => {
    const allocations = prepareAllocation({
      amountMinor: 500_000,
      method: "percentage",
      rows: [
        { productId: "bayengage", percentBps: 5000 },
        { productId: "bayreviews", percentBps: 5000 },
      ],
    });
    const lines = buildEmployeeCostLines({
      allocationId: "emp-01_2026-12",
      employee,
      financialPeriod: "2026-12",
      currency: "USD",
      allocations,
      illustrative: false,
      status: "posted",
    });

    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.amountMinor).sort((a, b) => a - b)).toEqual([250_000, 250_000]);
    const engage = lines.find((line) => line.productId === "bayengage");
    expect(engage?.amountMinor).toBe(250_000);
    expect(engage?.percentBps).toBeUndefined();
    expect(engage?.id).toBe("emp-01_2026-12_bayengage");

    for (const line of lines) {
      const body = employeeCostLineBody(line);
      expect(body.productId === "bayengage" || body.productId === "bayreviews").toBe(true);
      expect(Object.keys(body).sort()).toEqual([
        "allocationId",
        "amountMinor",
        "currency",
        "designation",
        "employeeCode",
        "employeeId",
        "employmentStatus",
        "financialPeriod",
        "illustrative",
        "name",
        "productId",
        "status",
        "team",
      ]);
      expect(JSON.stringify(body)).not.toContain("monthlyCostMinor");
      expect(JSON.stringify(body)).not.toContain("percentBps");
      expect(JSON.stringify(body)).not.toContain("allocationTotalMinor");
      expect(body.amountMinor).not.toBe(500_000);
    }
  });

  it("keeps a multi-product employee on each allocated product with that product's share", () => {
    const allocation: EmployeeAllocation = {
      id: "emp-01_2026-12",
      employeeId: "emp-01",
      financialPeriod: "2026-12",
      currency: "USD",
      monthlyCostMinor: 500_000,
      allocations: [
        { productId: "bayengage", percentBps: 6_000, amountMinor: 300_000 },
        { productId: "bayrewards", percentBps: 4_000, amountMinor: 200_000 },
      ],
      allocationTotalMinor: 500_000,
      illustrative: false,
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
      createdBy: "admin",
    };
    expect(employeeAllocatedToProduct(allocation, "bayengage")).toBe(true);
    expect(employeeAllocatedToProduct(allocation, "bayrewards")).toBe(true);
    expect(employeeAllocatedToProduct(allocation, "inboxeagle")).toBe(false);
    expect(employeeAllocatedToProduct(allocation, "all")).toBe(false);
    expect(allocationSliceForProduct(allocation, "bayengage")).toEqual({ productId: "bayengage", percentBps: 6_000, amountMinor: 300_000 });
    expect(allocationSliceForProduct(allocation, "bayrewards")?.amountMinor).toBe(200_000);
    expect(allocationSliceForProduct(allocation, "bayengage")?.amountMinor).not.toBe(allocation.monthlyCostMinor);
  });

  it("keeps a common group name and falls back for older records", () => {
    expect(commonEmployeeGroupName("Support Team")).toBe("Support Team");
    expect(commonEmployeeGroupName("  Shared Resources  ")).toBe("Shared Resources");
    expect(commonEmployeeGroupName("")).toBe("Common");
    expect(commonEmployeeGroupName(undefined)).toBe("Common");
  });

  it("sorts employee and Common team names alphabetically without regard to case", () => {
    const names = ["Team CS", "akhila", "Althaf", "team Deliverability", "Arun"];
    expect([...names].sort(compareEmployeeCostNames)).toEqual(["akhila", "Althaf", "Arun", "Team CS", "team Deliverability"]);
  });

  it("keeps a stable common team id across months", () => {
    expect(commonEmployeeTeamId({ id: "USD_2026-12" })).toBe("USD_2026-12");
    expect(commonEmployeeTeamId({ id: "team-ops-jan", teamId: "team-ops" })).toBe("team-ops");
  });

  it("hides common headcount from product-readable share lines", () => {
    const line = { team: "Common", designation: "4 employees", employeeId: "team-ops" };
    expect(commonCostLineDesignation()).toBe("");
    expect(visibleEmployeeCostDesignation(line, false)).toBe("");
    expect(visibleEmployeeCostDesignation(line, true, new Map([["team-ops", 4]]))).toBe("4 employees");
    expect(visibleEmployeeCostDesignation({ team: "Engineering", designation: "Engineer", employeeId: "emp-01" }, false)).toBe("Engineer");
  });
});
