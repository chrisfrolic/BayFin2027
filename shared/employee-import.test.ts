import { describe, expect, it } from "vitest";
import { findExistingImportMatch, parseEmployeeImportRows } from "./employee-import";
import type { Product } from "./types";

const products: Product[] = [
  {
    id: "reviews",
    name: "BayReviews",
    code: "REV",
    description: "",
    status: "active",
    logoUrl: "",
    manager: "",
    launchDate: "",
    website: "",
    archived: false,
    illustrative: false,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    createdBy: "admin",
  },
  {
    id: "engage",
    name: "BayEngage",
    code: "ENG",
    description: "",
    status: "active",
    logoUrl: "",
    manager: "",
    launchDate: "",
    website: "",
    archived: false,
    illustrative: false,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    createdBy: "admin",
  },
  {
    id: "rewards",
    name: "BayRewards",
    code: "REW",
    description: "",
    status: "active",
    logoUrl: "",
    manager: "",
    launchDate: "",
    website: "",
    archived: false,
    illustrative: false,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    createdBy: "admin",
  },
];

const fileRows = [
  { employeeCode: "", name: "Revathi", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 1299, currency: "USD" },
  { employeeCode: "", name: "Monika", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 548, currency: "USD" },
  { employeeCode: "", name: "Muthukannan", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 493, currency: "USD" },
  { employeeCode: "", name: "Balaji", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 434, currency: "USD" },
  { employeeCode: "", name: "Bharkavi", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 426, currency: "USD" },
  { employeeCode: "", name: "Akhila", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 2106, currency: "USD" },
  { employeeCode: "", name: "Gayathiri", "\u00a0designation": "", team: "BayReviews", employmentStatus: "Active", joiningDate: "", monthlyCost: 728, currency: "USD" },
];

describe("employee excel import", () => {
  it("accepts the 7-row admin file with blank optional fields", () => {
    const parsed = parseEmployeeImportRows(fileRows, products, "USD");
    expect(parsed.errors).toEqual([]);
    expect(parsed.employees).toHaveLength(7);
    expect(parsed.employees[0]).toMatchObject({
      name: "Revathi",
      employeeCode: "",
      designation: "",
      joiningDate: "",
      team: "BayReviews",
      monthlyCostMinor: 129_900,
      currency: "USD",
    });
    expect(parsed.employees.reduce((sum, row) => sum + row.monthlyCostMinor, 0)).toBe(603_400);
  });

  it("parses multi-product allocations and rejects invalid files before any write", () => {
    const parsed = parseEmployeeImportRows([
      { name: "Althaf", team: "BayEngage", monthlyCost: "1120", currency: "USD", allocations: "BayEngage 80%; BayRewards 20%" },
      { name: "X", team: "BayEngage", monthlyCost: "10", currency: "USD" },
    ], products, "USD");
    expect(parsed.employees[0]?.allocations).toEqual([
      { productId: "engage", percentBps: 8000, amountMinor: 89_600 },
      { productId: "rewards", percentBps: 2000, amountMinor: 22_400 },
    ]);
    expect(parsed.errors).toEqual(["Row 3: Enter a name."]);
  });

  it("matches retries by employee ID or blank-code name and product", () => {
    const row = parseEmployeeImportRows([{ name: "Revathi", team: "BayReviews", monthlyCost: "1299", currency: "USD" }], products, "USD").employees[0];
    expect(findExistingImportMatch(row, [{ id: "1", employeeCode: "", name: "Revathi", team: "BayReviews" }])?.id).toBe("1");
    expect(findExistingImportMatch({ ...row, employeeCode: "TB-9" }, [{ id: "2", employeeCode: "TB-9", name: "Other", team: "BayEngage" }])?.id).toBe("2");
  });
});
