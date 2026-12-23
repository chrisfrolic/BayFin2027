export type OverviewKpiScope = "company" | "product" | "assigned";

export type KpiTooltipCopy = string;

export function overviewKpiScope(company: boolean, productId: string): OverviewKpiScope {
  if (productId !== "all") return "product";
  return company ? "company" : "assigned";
}

export function overviewKpiTooltips(scope: OverviewKpiScope): Record<
  "revenue" | "expenses" | "net" | "operating" | "employees" | "margin",
  KpiTooltipCopy
> {
  return {
    revenue:
      scope === "company"
        ? "Posted revenue across all products"
        : scope === "assigned"
          ? "Posted revenue across assigned products"
          : "Posted revenue for the selected product",
    expenses:
      scope === "company"
        ? "Employee costs + Infrastructure costs + Marketing costs + Other expenses, including unallocated amounts"
        : "Employee costs + Infrastructure costs + Marketing costs + Other expenses",
    net: "Total revenue − Total expenses",
    operating: "Infrastructure costs + Marketing costs + Other expenses",
    employees:
      scope === "company"
        ? "Allocated employee cost + Unallocated employee cost"
        : "Allocated employee-cost shares, including shared allocations",
    margin: "(Net contribution ÷ Total revenue) × 100",
  };
}

export const workspaceKpiTooltips: Record<
  "revenue" | "employees" | "infrastructure" | "marketing" | "other" | "expenses" | "net" | "margin",
  KpiTooltipCopy
> = {
  revenue: "Posted revenue for the selected product",
  employees: "Allocated employee-cost shares, including shared allocations",
  infrastructure: "Allocated infrastructure costs",
  marketing: "Allocated marketing costs",
  other: "Allocated other expenses, excluding employee and infrastructure costs",
  expenses: "Employee cost allocation + Infrastructure costs + Marketing costs + Other expenses",
  net: "Product revenue − Total expenses",
  margin: "(Net contribution ÷ Product revenue) × 100",
};

export const marketingKpiTooltips: Record<
  "total" | "current" | "previous" | "growth" | "recurring" | "oneTime",
  KpiTooltipCopy
> = {
  total: "Posted marketing costs for the selected month",
  current: "Posted marketing costs for the selected month",
  previous: "Posted marketing costs for the previous month",
  growth: "((Current month marketing spend − Previous month marketing spend) ÷ Previous month marketing spend) × 100",
  recurring: "Posted recurring marketing costs for the selected month",
  oneTime: "Posted one-time marketing costs for the selected month",
};
