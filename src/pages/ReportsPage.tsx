import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { visibleEmployeeCostDesignation } from "@shared/employee-costs";
import { formatBps, formatMoney } from "@shared/money";
import { FIRST_REPORTING_PERIOD, latestReportingPeriod, periodLabel, periodsBetween, reportingPeriods } from "@shared/periods";
import type { FinancialSummary } from "@shared/types";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { allocatedProductNames, isVisibleAllocation } from "@/lib/allocation-display";
import { combineAssigned } from "@/lib/combine";
import { exportCsv, exportExcel, majorUnits } from "@/lib/export";
import { infrastructureCategoryLabel, infrastructureCategoryMatches } from "@shared/infrastructure-categories";
import { categoryLabel, COST_TYPE_LABEL, MARKETING_CHANNEL_LABEL } from "@/lib/labels";
import { canAccessOperationsModules, canViewCommonHeadcount, canViewCompanyInfrastructure, employeeShareProductIds, hasCompanyAccess, infrastructureLineProductIds, salaryRegisterVisible } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { getSummary, listCategories, listCommonEmployeeCosts, listEmployeeCostLines, listEmployees, listExpenseLines, listExpenses, listInfrastructure, listInfrastructureCategories, listInfrastructureLines, listProducts, listRevenue } from "@/services/api";
import { listAiCategories, listAiCostLines, listAiCosts } from "@/services/ai-costs";
import { listMarketingCategories, listMarketingCostLines, listMarketingCosts } from "@/services/marketing";
import { AI_BILLING_TYPE_LABEL } from "@/lib/labels";
import { normalizeAiBillingType } from "@shared/ai-costs";
import { normalizeCostType } from "@shared/recurring-expenses";

async function loadReportSummary(currency: string, period: string, company: boolean, productId: string, productIds: string[]): Promise<FinancialSummary | null> {
  if (company && productId === "all") return getSummary(currency, period, null);
  if (productId !== "all") return getSummary(currency, period, productId);
  const parts = (await Promise.all(productIds.map((id) => getSummary(currency, period, id)))).filter((item): item is FinancialSummary => item != null);
  return parts.length ? combineAssigned(parts, currency, period) : null;
}

const REPORTS = [
  ["company", "Company financial summary"],
  ["product", "Product financial summary"],
  ["revenue", "Monthly revenue"],
  ["expenses", "Monthly expenses"],
  ["marketing", "Monthly marketing expenditure"],
  ["marketing-categories", "Category-wise marketing expenditure"],
  ["marketing-products", "Product-wise marketing expenditure"],
  ["marketing-vendors", "Vendor-wise marketing expenditure"],
  ["marketing-channels", "Channel-wise marketing expenditure"],
  ["marketing-recurring", "Recurring marketing expenditure"],
  ["marketing-onetime", "One-time marketing expenditure"],
  ["ai", "Monthly AI expenditure"],
  ["ai-categories", "Category-wise AI expenditure"],
  ["ai-products", "Product-wise AI expenditure"],
  ["ai-providers", "Provider-wise AI expenditure"],
  ["ai-recurring", "Recurring AI expenditure"],
  ["ai-onetime", "One-time AI expenditure"],
  ["employees", "Employee cost"],
  ["infrastructure", "Infrastructure cost"],
  ["contribution", "Product contribution"],
  ["categories", "Expense category breakdown"],
] as const;

export default function ReportsPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const [report, setReport] = useState<(typeof REPORTS)[number][0]>("company");
  const openMonths = reportingPeriods();
  const earliest = FIRST_REPORTING_PERIOD;
  const latest = latestReportingPeriod();
  const [start, setStart] = useState(period < earliest ? earliest : period);
  const [end, setEnd] = useState(period > latest ? latest : period);
  const [categoryId, setCategoryId] = useState("all");
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const categories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const marketingCategories = useQuery({ queryKey: ["categories", "marketing"], queryFn: listMarketingCategories });
  const aiCategories = useQuery({ queryKey: ["categories", "ai"], queryFn: listAiCategories });
  const infrastructureCategories = useQuery({ queryKey: ["categories", "infrastructure"], queryFn: listInfrastructureCategories });
  const names = useMemo(() => new Map((categories.data ?? []).map((category) => [category.id, category.name])), [categories.data]);
  const marketingNames = useMemo(() => new Map((marketingCategories.data ?? []).map((category) => [category.id, category.name])), [marketingCategories.data]);
  const aiNames = useMemo(() => new Map((aiCategories.data ?? []).map((category) => [category.id, category.name])), [aiCategories.data]);
  const infrastructureNames = infrastructureCategories.data ?? [];
  const productName = (id: string) => products.data?.find((item) => item.id === id)?.name ?? id;
  const company = profile ? hasCompanyAccess(profile) : false;
  const periods = useMemo(() => (start <= end ? periodsBetween(start, end) : [end]), [start, end]);
  const data = useQuery({
    queryKey: ["report", report, currency, periods.join("|"), productId, categoryId, profile?.id, profile?.role, profile?.productIds.join("|"), marketingCategories.data?.length ?? 0, aiCategories.data?.length ?? 0, infrastructureCategories.data?.length ?? 0],
    enabled: !!profile,
    queryFn: async (): Promise<Record<string, string>[]> => {
      if (!profile) return [];
      const summaries = await Promise.all(periods.map((item) => loadReportSummary(currency, item, company, productId, profile.productIds)));
      if (report === "company" || report === "contribution" || report === "product" || report === "categories") {
        return summaries.flatMap((summary, index): Record<string, string>[] => {
          if (!summary) return [];
          if (report === "categories") {
            return summary.expenseByCategory
              .filter((category) => categoryId === "all" || category.categoryId === categoryId)
              .map((category) => ({ Period: periodLabel(periods[index]), Category: categoryLabel(category.categoryId, names), Amount: majorUnits(category.amountMinor), Currency: currency }));
          }
          const figures = summary.products.filter((item) => productId === "all" || item.productId === productId);
          if (report === "company") {
            return [{
              Period: periodLabel(periods[index]),
              Revenue: majorUnits(summary.revenueMinor),
              Expenses: majorUnits(summary.expenseMinor),
              Contribution: majorUnits(summary.netContributionMinor),
              Margin: formatBps(summary.marginBps),
              "Expense ratio": formatBps(summary.expenseRatioBps),
              Currency: currency,
            }];
          }
          return figures.map((figure) => ({
            Period: periodLabel(periods[index]),
            Product: productName(figure.productId),
            Revenue: majorUnits(figure.revenueMinor),
            Expenses: majorUnits(figure.expenseMinor),
            Contribution: majorUnits(figure.netContributionMinor),
            Margin: formatBps(figure.marginBps),
            "Employee cost": majorUnits(figure.employeeCostMinor),
            Infrastructure: majorUnits(figure.infrastructureCostMinor),
            Marketing: majorUnits(figure.marketingCostMinor ?? 0),
            AI: majorUnits(figure.aiCostMinor ?? 0),
            Currency: currency,
          }));
        });
      }
      if (report === "revenue") {
        const groups = await Promise.all(periods.map((item) => listRevenue(currency, item, { company: company && productId === "all", productIds: productId === "all" ? profile.productIds : (company || profile.productIds.includes(productId) ? [productId] : []) })));
        return groups.flat().filter((record) => record.status === "posted" && (categoryId === "all" || record.categoryId === categoryId)).map((record) => ({
          Date: record.transactionDate,
          Period: record.financialPeriod,
          Product: productName(record.productId),
          Category: record.categoryId,
          Amount: majorUnits(record.amountMinor),
          Currency: record.currency,
          Description: record.description,
        }));
      }
      if (report === "employees" && !canAccessOperationsModules(profile.role)) return [];
      if (report === "infrastructure") {
        if (canViewCompanyInfrastructure(profile.role)) {
          const groups = await Promise.all(periods.map((item) => listInfrastructure(currency, item)));
          return groups.flat().filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId)) && infrastructureCategoryMatches(record.infraCategory, categoryId)).map((record) => ({
            Date: record.transactionDate,
            Period: record.financialPeriod,
            Name: record.name,
            Category: infrastructureCategoryLabel(record.infraCategory, infrastructureNames),
            Amount: majorUnits(record.amountMinor),
            Currency: record.currency,
            Products: allocatedProductNames(record, productName),
          }));
        }
        const visible = hasCompanyAccess(profile) ? (await listProducts()).map((product) => product.id) : profile.productIds;
        const ids = infrastructureLineProductIds(profile, productId, visible);
        const groups = await Promise.all(periods.map((item) => listInfrastructureLines(currency, item, ids)));
        return groups.flat().filter((record) => record.status === "posted" && record.amountMinor !== 0 && infrastructureCategoryMatches(record.infraCategory, categoryId)).map((record) => ({
          Date: record.transactionDate,
          Period: record.financialPeriod,
          Name: record.name,
          Category: infrastructureCategoryLabel(record.infraCategory, infrastructureNames),
          Amount: majorUnits(record.amountMinor),
          Currency: record.currency,
          Products: productName(record.productId),
        }));
      }
      if (report.startsWith("marketing")) {
        const loadParents = company && productId === "all";
        const ids = productId === "all" ? profile.productIds : (company || profile.productIds.includes(productId) ? [productId] : []);
        if (loadParents) {
          const groups = await Promise.all(periods.map((item) => listMarketingCosts(currency, item)));
          const posted = groups.flat().filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId)) && (categoryId === "all" || record.categoryId === categoryId));
          if (report === "marketing-categories") {
            const totals = new Map<string, number>();
            for (const record of posted) totals.set(`${record.financialPeriod}|${record.categoryId}`, (totals.get(`${record.financialPeriod}|${record.categoryId}`) ?? 0) + record.amountMinor);
            return [...totals.entries()].map(([key, amount]) => {
              const [itemPeriod, itemCategory] = key.split("|");
              return { Period: periodLabel(itemPeriod), Category: marketingNames.get(itemCategory) ?? itemCategory, Amount: majorUnits(amount), Currency: currency };
            });
          }
          if (report === "marketing-products") {
            return posted.flatMap((record) => record.allocations.filter((slice) => (productId === "all" || slice.productId === productId) && isVisibleAllocation(slice)).map((slice) => ({
              Period: record.financialPeriod,
              Product: productName(slice.productId),
              Name: record.name,
              Amount: majorUnits(slice.amountMinor),
              Currency: record.currency,
            })));
          }
          if (report === "marketing-vendors") {
            const totals = new Map<string, number>();
            for (const record of posted) totals.set(`${record.financialPeriod}|${record.vendor || "Unspecified"}`, (totals.get(`${record.financialPeriod}|${record.vendor || "Unspecified"}`) ?? 0) + record.amountMinor);
            return [...totals.entries()].map(([key, amount]) => {
              const [itemPeriod, vendor] = key.split("|");
              return { Period: periodLabel(itemPeriod), Vendor: vendor, Amount: majorUnits(amount), Currency: currency };
            });
          }
          if (report === "marketing-channels") {
            const totals = new Map<string, number>();
            for (const record of posted) totals.set(`${record.financialPeriod}|${record.channel}`, (totals.get(`${record.financialPeriod}|${record.channel}`) ?? 0) + record.amountMinor);
            return [...totals.entries()].map(([key, amount]) => {
              const [itemPeriod, channel] = key.split("|");
              return { Period: periodLabel(itemPeriod), Channel: MARKETING_CHANNEL_LABEL[channel as keyof typeof MARKETING_CHANNEL_LABEL] ?? channel, Amount: majorUnits(amount), Currency: currency };
            });
          }
          const filtered = posted.filter((record) => report === "marketing-recurring" ? normalizeCostType(record.costType) === "recurring" : report === "marketing-onetime" ? normalizeCostType(record.costType) === "one_time" : true);
          return filtered.map((record) => ({
            Date: record.transactionDate,
            Period: record.financialPeriod,
            Name: record.name,
            Category: marketingNames.get(record.categoryId) ?? record.categoryId,
            Channel: MARKETING_CHANNEL_LABEL[record.channel],
            Vendor: record.vendor,
            "Cost Type": COST_TYPE_LABEL[normalizeCostType(record.costType)],
            Amount: majorUnits(record.amountMinor),
            Currency: record.currency,
            Products: allocatedProductNames(record, productName),
          }));
        }
        const groups = await Promise.all(periods.map((item) => listMarketingCostLines(currency, item, ids)));
        const posted = groups.flat().filter((record) => record.status === "posted" && record.amountMinor !== 0 && (categoryId === "all" || record.categoryId === categoryId));
        if (report === "marketing-categories") {
          const totals = new Map<string, number>();
          for (const record of posted) totals.set(`${record.financialPeriod}|${record.categoryId}`, (totals.get(`${record.financialPeriod}|${record.categoryId}`) ?? 0) + record.amountMinor);
          return [...totals.entries()].map(([key, amount]) => {
            const [itemPeriod, itemCategory] = key.split("|");
            return { Period: periodLabel(itemPeriod), Category: marketingNames.get(itemCategory) ?? itemCategory, Amount: majorUnits(amount), Currency: currency };
          });
        }
        if (report === "marketing-products") {
          return posted.map((record) => ({ Period: record.financialPeriod, Product: productName(record.productId), Name: record.name, Amount: majorUnits(record.amountMinor), Currency: record.currency }));
        }
        if (report === "marketing-vendors") {
          const totals = new Map<string, number>();
          for (const record of posted) totals.set(`${record.financialPeriod}|${record.vendor || "Unspecified"}`, (totals.get(`${record.financialPeriod}|${record.vendor || "Unspecified"}`) ?? 0) + record.amountMinor);
          return [...totals.entries()].map(([key, amount]) => {
            const [itemPeriod, vendor] = key.split("|");
            return { Period: periodLabel(itemPeriod), Vendor: vendor, Amount: majorUnits(amount), Currency: currency };
          });
        }
        if (report === "marketing-channels") {
          const totals = new Map<string, number>();
          for (const record of posted) totals.set(`${record.financialPeriod}|${record.channel}`, (totals.get(`${record.financialPeriod}|${record.channel}`) ?? 0) + record.amountMinor);
          return [...totals.entries()].map(([key, amount]) => {
            const [itemPeriod, channel] = key.split("|");
            return { Period: periodLabel(itemPeriod), Channel: MARKETING_CHANNEL_LABEL[channel as keyof typeof MARKETING_CHANNEL_LABEL] ?? channel, Amount: majorUnits(amount), Currency: currency };
          });
        }
        const filtered = posted.filter((record) => report === "marketing-recurring" ? normalizeCostType(record.costType) === "recurring" : report === "marketing-onetime" ? normalizeCostType(record.costType) === "one_time" : true);
        return filtered.map((record) => ({
          Date: record.transactionDate,
          Period: record.financialPeriod,
          Name: record.name,
          Category: marketingNames.get(record.categoryId) ?? record.categoryId,
          Channel: MARKETING_CHANNEL_LABEL[record.channel],
          Vendor: record.vendor,
          "Cost Type": COST_TYPE_LABEL[normalizeCostType(record.costType)],
          Amount: majorUnits(record.amountMinor),
          Currency: record.currency,
          Products: productName(record.productId),
        }));
      }
      if (report.startsWith("ai")) {
        const loadParents = company && productId === "all";
        const ids = productId === "all" ? profile.productIds : (company || profile.productIds.includes(productId) ? [productId] : []);
        if (loadParents) {
          const groups = await Promise.all(periods.map((item) => listAiCosts(currency, item)));
          const posted = groups.flat().filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId)) && (categoryId === "all" || record.categoryId === categoryId));
          if (report === "ai-categories") {
            const totals = new Map<string, number>();
            for (const record of posted) totals.set(`${record.financialPeriod}|${record.categoryId}`, (totals.get(`${record.financialPeriod}|${record.categoryId}`) ?? 0) + record.amountMinor);
            return [...totals.entries()].map(([key, amount]) => {
              const [itemPeriod, itemCategory] = key.split("|");
              return { Period: periodLabel(itemPeriod), Category: aiNames.get(itemCategory) ?? itemCategory, Amount: majorUnits(amount), Currency: currency };
            });
          }
          if (report === "ai-products") {
            return posted.flatMap((record) => record.allocations.filter((slice) => (productId === "all" || slice.productId === productId) && isVisibleAllocation(slice)).map((slice) => ({
              Period: record.financialPeriod,
              Product: productName(slice.productId),
              Name: record.platformName || record.name,
              Amount: majorUnits(slice.amountMinor),
              Currency: record.currency,
            })));
          }
          if (report === "ai-providers") {
            const totals = new Map<string, number>();
            for (const record of posted) totals.set(`${record.financialPeriod}|${record.provider || "Unspecified"}`, (totals.get(`${record.financialPeriod}|${record.provider || "Unspecified"}`) ?? 0) + record.amountMinor);
            return [...totals.entries()].map(([key, amount]) => {
              const [itemPeriod, provider] = key.split("|");
              return { Period: periodLabel(itemPeriod), Provider: provider, Amount: majorUnits(amount), Currency: currency };
            });
          }
          const filtered = posted.filter((record) => report === "ai-recurring" ? normalizeAiBillingType(record.billingType) === "recurring" : report === "ai-onetime" ? normalizeAiBillingType(record.billingType) === "one_time" : true);
          return filtered.map((record) => ({
            Date: record.transactionDate,
            Period: record.financialPeriod,
            Provider: record.provider,
            Platform: record.platformName || record.name,
            Category: aiNames.get(record.categoryId) ?? record.categoryId,
            Vendor: record.vendor,
            "Billing Type": AI_BILLING_TYPE_LABEL[normalizeAiBillingType(record.billingType)],
            Amount: majorUnits(record.amountMinor),
            Currency: record.currency,
            Products: allocatedProductNames(record, productName),
          }));
        }
        const groups = await Promise.all(periods.map((item) => listAiCostLines(currency, item, ids)));
        const posted = groups.flat().filter((record) => record.status === "posted" && record.amountMinor !== 0 && (categoryId === "all" || record.categoryId === categoryId));
        if (report === "ai-categories") {
          const totals = new Map<string, number>();
          for (const record of posted) totals.set(`${record.financialPeriod}|${record.categoryId}`, (totals.get(`${record.financialPeriod}|${record.categoryId}`) ?? 0) + record.amountMinor);
          return [...totals.entries()].map(([key, amount]) => {
            const [itemPeriod, itemCategory] = key.split("|");
            return { Period: periodLabel(itemPeriod), Category: aiNames.get(itemCategory) ?? itemCategory, Amount: majorUnits(amount), Currency: currency };
          });
        }
        if (report === "ai-products") {
          return posted.map((record) => ({ Period: record.financialPeriod, Product: productName(record.productId), Name: record.platformName || record.name, Amount: majorUnits(record.amountMinor), Currency: record.currency }));
        }
        if (report === "ai-providers") {
          const totals = new Map<string, number>();
          for (const record of posted) totals.set(`${record.financialPeriod}|${record.provider || "Unspecified"}`, (totals.get(`${record.financialPeriod}|${record.provider || "Unspecified"}`) ?? 0) + record.amountMinor);
          return [...totals.entries()].map(([key, amount]) => {
            const [itemPeriod, provider] = key.split("|");
            return { Period: periodLabel(itemPeriod), Provider: provider, Amount: majorUnits(amount), Currency: currency };
          });
        }
        const filtered = posted.filter((record) => report === "ai-recurring" ? normalizeAiBillingType(record.billingType) === "recurring" : report === "ai-onetime" ? normalizeAiBillingType(record.billingType) === "one_time" : true);
        return filtered.map((record) => ({
          Date: record.transactionDate,
          Period: record.financialPeriod,
          Provider: record.provider,
          Platform: record.platformName || record.name,
          Category: aiNames.get(record.categoryId) ?? record.categoryId,
          Vendor: record.vendor,
          "Billing Type": AI_BILLING_TYPE_LABEL[normalizeAiBillingType(record.billingType)],
          Amount: majorUnits(record.amountMinor),
          Currency: record.currency,
          Products: productName(record.productId),
        }));
      }
      if (report === "expenses") {
        if (!company) {
          const ids = productId === "all" ? profile.productIds : (profile.productIds.includes(productId) ? [productId] : []);
          const groups = await Promise.all(periods.map((item) => listExpenseLines(currency, item, ids)));
          return groups.flat().filter((record) => record.status === "posted" && record.amountMinor !== 0 && (categoryId === "all" || record.categoryId === categoryId)).map((record) => ({
            Date: record.transactionDate,
            Period: record.financialPeriod,
            Name: record.name,
            Category: categoryLabel(record.categoryId, names),
            Amount: majorUnits(record.amountMinor),
            Currency: record.currency,
            Products: productName(record.productId),
          }));
        }
        const groups = await Promise.all(periods.map((item) => listExpenses(currency, item)));
        return groups.flat().filter((record) => record.status === "posted" && (productId === "all" || record.productIds.includes(productId)) && (categoryId === "all" || record.categoryId === categoryId)).map((record) => ({
          Date: record.transactionDate,
          Period: record.financialPeriod,
          Name: record.name,
          Category: categoryLabel(record.categoryId, names),
          Amount: majorUnits(record.amountMinor),
          Currency: record.currency,
          Products: allocatedProductNames(record, productName),
        }));
      }
      if (salaryRegisterVisible(profile, productId)) {
        const employees = await listEmployees();
        const rows = employees.map((employee) => ({
          "Employee ID": employee.employeeCode,
          Name: employee.name,
          Team: employee.team,
          Status: employee.employmentStatus,
          "Monthly cost": majorUnits(employee.monthlyCostMinor),
          Currency: employee.currency,
        }));
        const commons = await Promise.all(periods.map((item) => listCommonEmployeeCosts(currency, item)));
        for (const team of commons.flat()) {
          if (team.headcount < 1) continue;
          rows.push({
            "Employee ID": "",
            Name: team.name,
            Team: "Common",
            Status: "active",
            "Monthly cost": majorUnits(team.monthlyCostMinor),
            Currency: team.currency,
          });
        }
        return rows;
      }
      const shareIds = employeeShareProductIds(profile, productId);
      const shares = await Promise.all(periods.map((item) => listEmployeeCostLines(currency, item, shareIds)));
      const showCommonHeadcount = canViewCommonHeadcount(profile.role);
      const commonHeadcountById = showCommonHeadcount
        ? new Map((await Promise.all(periods.map((item) => listCommonEmployeeCosts(currency, item)))).flat().map((team) => [team.id, team.headcount]))
        : undefined;
      return shares.flat().filter((line) => line.amountMinor !== 0).map((line) => ({
        Period: line.financialPeriod,
        Product: productName(line.productId),
        "Employee ID": line.employeeCode,
        Name: line.name,
        Designation: visibleEmployeeCostDesignation(line, showCommonHeadcount, commonHeadcountById),
        Status: line.employmentStatus,
        "Allocated cost": majorUnits(line.amountMinor),
        Currency: line.currency,
      }));
    },
  });

  if (!profile) return null;
  const rows = data.data ?? [];
  const columns = rows[0] ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-2xl border border-[#E6E8EF] bg-white p-4 md:grid-cols-4">
        <label className="text-sm font-medium">Report
          <select className={`${controlClass} mt-1`} value={report} onChange={(event) => setReport(event.target.value as (typeof REPORTS)[number][0])}>
            {REPORTS.filter(([value]) => value !== "employees" || canAccessOperationsModules(profile.role)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">From
          <select className={`${controlClass} mt-1`} value={openMonths.includes(start) ? start : earliest} onChange={(event) => setStart(event.target.value)} aria-label="Report start month">
            {[...openMonths].reverse().map((value) => <option key={value} value={value}>{periodLabel(value)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">To
          <select className={`${controlClass} mt-1`} value={openMonths.includes(end) ? end : latest} onChange={(event) => setEnd(event.target.value)} aria-label="Report end month">
            {[...openMonths].reverse().map((value) => <option key={value} value={value}>{periodLabel(value)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Category
          <select className={`${controlClass} mt-1`} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="all">All categories</option>
            {(report.startsWith("marketing") ? marketingCategories.data ?? [] : report.startsWith("ai") ? aiCategories.data ?? [] : report === "infrastructure" ? infrastructureCategories.data ?? [] : categories.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={rows.length === 0} onClick={() => exportCsv(`bayiq-${report}.csv`, rows)}>Export CSV</Button>
        <Button variant="secondary" disabled={rows.length === 0} onClick={() => void exportExcel(`bayiq-${report}.xlsx`, rows, "Report")}>Export Excel</Button>
      </div>
      {report === "employees" && !salaryRegisterVisible(profile, productId) ? <p className="text-sm text-[#667085]">Each row is the cost share for one product. Full monthly salaries are included only on the company-wide employee report for Admin and HR / Finance.</p> : null}
      {data.isLoading ? <LoadingBlock label="Building report…" /> : null}
      {data.error ? <ErrorNote message={errorMessage(data.error)} /> : null}
      {!data.isLoading && rows.length === 0 ? <EmptyState title="No rows for these filters" body="Change the period, product, or category. Exports use the rows shown here." /> : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{columns.map((column) => <th key={column} className="px-3 py-3 font-medium">{column}</th>)}</tr>
            </thead>
            <tbody>
              {rows.slice(0, 200).map((row, index) => (
                <tr key={index} className="border-b border-[#F2F4F7]">
                  {columns.map((column) => <td key={column} className="px-3 py-2">{String(row[column] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 200 ? <p className="px-3 py-2 text-xs text-[#667085]">Showing 200 of {rows.length} rows. The export includes every filtered row.</p> : null}
        </div>
      ) : null}
      <p className="text-xs text-[#667085]">Amounts are in major currency units. Sample preview value {formatMoney(0, currency)} uses the same currency formatter as the dashboards.</p>
    </div>
  );
}
