import { describe, expect, it } from "vitest";
import { prepareAllocation } from "./finance";
import { buildEmployeeCostLines, employeeCostLineBody } from "./employee-costs";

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
    expect(engage?.percentBps).toBe(5_000);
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
        "percentBps",
        "productId",
        "status",
        "team",
      ]);
      expect(JSON.stringify(body)).not.toContain("monthlyCostMinor");
      expect(body.percentBps).toBe(5_000);
      expect(JSON.stringify(body)).not.toContain("allocationTotalMinor");
      expect(body.amountMinor).not.toBe(500_000);
    }
  });
});
