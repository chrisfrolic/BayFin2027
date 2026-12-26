import type { AllocationSlice, CategoryAmount, InfraAmount, ProductFigures } from "./types";
import { FinanceInputError, assertIntegerMinor, ratioBps } from "./money";
import { currentPeriod } from "./periods";
export { currentPeriod };

export interface LedgerRevenue {
  id: string;
  productId: string;
  amountMinor: number;
  status: "posted" | "void";
}

export interface LedgerSlice {
  productId: string;
  amountMinor: number;
}

export interface LedgerExpense {
  id: string;
  amountMinor: number;
  categoryId: string;
  status: "posted" | "void";
  allocations: LedgerSlice[];
}

export interface LedgerInfrastructure {
  id: string;
  amountMinor: number;
  infraCategory: string;
  status: "posted" | "void";
  allocations: LedgerSlice[];
}

export interface LedgerEmployeeAllocation {
  id: string;
  employeeId: string;
  monthlyCostMinor: number;
  allocations: LedgerSlice[];
}

export interface LedgerEmployee {
  id: string;
  employmentStatus: "active" | "inactive";
  monthlyCostMinor: number;
  headcount?: number;
}

export interface SummaryInput {
  revenues: LedgerRevenue[];
  expenses: LedgerExpense[];
  marketing?: LedgerExpense[];
  ai?: LedgerExpense[];
  infrastructure: LedgerInfrastructure[];
  employeeAllocations: LedgerEmployeeAllocation[];
  employees: LedgerEmployee[];
  productIds: string[];
  activeProductCount: number;
  /** When true, active employees with no allocation count as unallocated cost. Use only for the open month. */
  accrueUnallocatedEmployees: boolean;
}

export interface SummaryBody {
  revenueMinor: number;
  expenseMinor: number;
  employeeCostMinor: number;
  infrastructureCostMinor: number;
  marketingCostMinor: number;
  aiCostMinor: number;
  otherExpenseMinor: number;
  unallocatedExpenseMinor: number;
  netContributionMinor: number;
  marginBps: number | null;
  expenseRatioBps: number | null;
  activeProductCount: number;
  employeeCount: number;
  activeEmployeeCount: number;
  totalEmployeeCostMinor: number;
  allocatedEmployeeCostMinor: number;
  unallocatedEmployeeCostMinor: number;
  allocationCompletionBps: number | null;
  infraByCategory: InfraAmount[];
  expenseByCategory: CategoryAmount[];
  products: ProductFigures[];
  reconciliationWarnings: string[];
}

interface Bucket {
  revenueMinor: number;
  employeeCostMinor: number;
  infrastructureCostMinor: number;
  marketingCostMinor: number;
  aiCostMinor: number;
  otherExpenseMinor: number;
  categories: Map<string, number>;
  infra: Map<string, number>;
}

function emptyBucket(): Bucket {
  return {
    revenueMinor: 0,
    employeeCostMinor: 0,
    infrastructureCostMinor: 0,
    marketingCostMinor: 0,
    aiCostMinor: 0,
    otherExpenseMinor: 0,
    categories: new Map(),
    infra: new Map(),
  };
}

function addMap(map: Map<string, number>, key: string, amount: number): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function sortedEntries(map: Map<string, number>): [string, number][] {
  return [...map.entries()].filter(([, amount]) => amount !== 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function categoryTotals(map: Map<string, number>): CategoryAmount[] {
  return sortedEntries(map).map(([categoryId, amountMinor]) => ({ categoryId, amountMinor }));
}

function infraTotals(map: Map<string, number>): InfraAmount[] {
  return sortedEntries(map).map(([category, amountMinor]) => ({ category, amountMinor }));
}

export function splitByBasisPoints(
  totalMinor: number,
  parts: { productId: string; percentBps: number }[],
): AllocationSlice[] {
  assertIntegerMinor(totalMinor, "Amount");
  if (parts.some((part) => !Number.isInteger(part.percentBps) || part.percentBps < 0)) {
    throw new FinanceInputError("Negative allocation is not allowed.");
  }
  const ids = parts.map((part) => part.productId);
  if (new Set(ids).size !== ids.length) throw new FinanceInputError("Each product can only appear once in an allocation.");
  if (parts.length === 0) return [];
  const bpsSum = parts.reduce((sum, part) => sum + part.percentBps, 0);
  if (bpsSum !== 10_000) throw new FinanceInputError("Allocations must equal 100%.");

  const sign = totalMinor < 0 ? -1 : 1;
  const total = Math.abs(totalMinor);
  const rows = parts.map((part, index) => {
    const exact = (total * part.percentBps) / 10_000;
    const base = Math.floor(exact);
    return { ...part, base, fraction: exact - base, index };
  });
  let remaining = total - rows.reduce((sum, row) => sum + row.base, 0);
  const order = [...rows].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  let cursor = 0;
  while (remaining > 0) {
    order[cursor % order.length].base += 1;
    remaining -= 1;
    cursor += 1;
  }
  return rows.map((row) => ({
    productId: row.productId,
    percentBps: row.percentBps,
    amountMinor: row.base * sign,
  }));
}

export function basisPointsFromWeights(weights: { productId: string; weight: number }[]): { productId: string; percentBps: number }[] {
  if (weights.length === 0) throw new FinanceInputError("Choose at least one product.");
  if (weights.some((weight) => !Number.isFinite(weight.weight) || weight.weight < 0)) {
    throw new FinanceInputError("Negative allocation is not allowed.");
  }
  const ids = weights.map((weight) => weight.productId);
  if (new Set(ids).size !== ids.length) throw new FinanceInputError("Each product can only appear once in an allocation.");
  const total = weights.reduce((sum, weight) => sum + weight.weight, 0);
  if (total === 0) throw new FinanceInputError("Revenue-based allocation needs product revenue in this period.");
  const rows = weights.map((weight, index) => {
    const exact = (weight.weight * 10_000) / total;
    const base = Math.floor(exact);
    return { productId: weight.productId, base, fraction: exact - base, index };
  });
  let remaining = 10_000 - rows.reduce((sum, row) => sum + row.base, 0);
  const order = [...rows].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  let cursor = 0;
  while (remaining > 0) {
    order[cursor % order.length].base += 1;
    remaining -= 1;
    cursor += 1;
  }
  return rows.map((row) => ({ productId: row.productId, percentBps: row.base }));
}

export function equalBasisPoints(productIds: string[]): { productId: string; percentBps: number }[] {
  if (productIds.length === 0) throw new FinanceInputError("Choose at least one product.");
  if (new Set(productIds).size !== productIds.length) {
    throw new FinanceInputError("Each product can only appear once in an allocation.");
  }
  const base = Math.floor(10_000 / productIds.length);
  const remainder = 10_000 - base * productIds.length;
  return productIds.map((productId, index) => ({
    productId,
    percentBps: base + (index < remainder ? 1 : 0),
  }));
}

export function prepareAllocation(input: {
  amountMinor: number;
  method: "direct" | "percentage" | "equal" | "revenue" | "manual";
  rows: { productId: string; percentBps?: number; amountMinor?: number }[];
  revenueWeights?: { productId: string; weight: number }[];
}): AllocationSlice[] {
  assertIntegerMinor(input.amountMinor, "Amount");
  const rows = input.rows.filter((row) => row.productId);
  if (input.method === "direct") {
    if (rows.length !== 1) throw new FinanceInputError("A direct expense must be assigned to one product.");
    return splitByBasisPoints(input.amountMinor, [{ productId: rows[0].productId, percentBps: 10_000 }]);
  }
  if (input.method === "equal") {
    return splitByBasisPoints(
      input.amountMinor,
      equalBasisPoints(rows.map((row) => row.productId)),
    );
  }
  if (input.method === "percentage") {
    return splitByBasisPoints(
      input.amountMinor,
      rows.map((row) => {
        const percentBps = row.percentBps;
        if (percentBps === undefined || !Number.isInteger(percentBps)) throw new FinanceInputError("Enter allocation percentages.");
        return { productId: row.productId, percentBps };
      }),
    );
  }
  if (input.method === "revenue") {
    const weights = (input.revenueWeights ?? []).filter((weight) => rows.some((row) => row.productId === weight.productId));
    const points = basisPointsFromWeights(
      rows.map((row) => ({
        productId: row.productId,
        weight: weights.find((weight) => weight.productId === row.productId)?.weight ?? 0,
      })),
    );
    return splitByBasisPoints(input.amountMinor, points);
  }
  const amounts = rows.map((row) => {
    const amountMinor = row.amountMinor;
    if (amountMinor === undefined || !Number.isInteger(amountMinor)) throw new FinanceInputError("Enter an allocated amount for each product.");
    return { productId: row.productId, amountMinor };
  });
  if (new Set(amounts.map((row) => row.productId)).size !== amounts.length) {
    throw new FinanceInputError("Each product can only appear once in an allocation.");
  }
  const sum = amounts.reduce((total, row) => total + row.amountMinor, 0);
  if (sum !== input.amountMinor) throw new FinanceInputError("Manual allocations must equal the expense amount.");
  if (amounts.some((row) => (input.amountMinor >= 0 ? row.amountMinor < 0 : row.amountMinor > 0))) {
    throw new FinanceInputError("Allocated amounts must use the same sign as the expense.");
  }
  const points = basisPointsFromWeights(amounts.map((row) => ({ productId: row.productId, weight: Math.abs(row.amountMinor) })));
  return amounts.map((row) => ({
    productId: row.productId,
    amountMinor: row.amountMinor,
    percentBps: points.find((point) => point.productId === row.productId)?.percentBps ?? 0,
  }));
}

export function assertAllocationSlices(amountMinor: number, allocations: AllocationSlice[], allowEmpty = false): void {
  assertIntegerMinor(amountMinor, "Amount");
  if (allocations.length === 0) {
    if (allowEmpty) return;
    throw new FinanceInputError("Allocate this cost across products.");
  }
  const productIds = allocations.map((slice) => slice.productId);
  if (productIds.some((productId) => !productId) || new Set(productIds).size !== productIds.length) {
    throw new FinanceInputError("Each product can only appear once in an allocation.");
  }
  const allocated = allocations.reduce((sum, slice) => sum + slice.amountMinor, 0);
  if (allocated !== amountMinor) throw new FinanceInputError("Allocated amounts must equal the transaction amount.");
  const percentBps = allocations.reduce((sum, slice) => sum + slice.percentBps, 0);
  if (percentBps !== 10_000) throw new FinanceInputError("Allocations must equal 100%.");
}

function bucketOf(map: Map<string, Bucket>, productId: string): Bucket {
  let bucket = map.get(productId);
  if (!bucket) {
    bucket = emptyBucket();
    map.set(productId, bucket);
  }
  return bucket;
}

export function buildPeriodSummary(input: SummaryInput): SummaryBody {
  const warnings: string[] = [];
  const revenues = postedUnique(input.revenues, "revenue record", warnings);
  const expenses = postedUnique(input.expenses, "expense", warnings);
  const marketing = postedUnique(input.marketing ?? [], "marketing cost", warnings);
  const ai = postedUnique(input.ai ?? [], "AI cost", warnings);
  const infrastructure = postedUnique(input.infrastructure, "infrastructure cost", warnings);

  const products = new Map<string, Bucket>();
  for (const productId of input.productIds) products.set(productId, emptyBucket());

  let revenueMinor = 0;
  for (const revenue of revenues) {
    assertIntegerMinor(revenue.amountMinor, "Revenue");
    revenueMinor += revenue.amountMinor;
    bucketOf(products, revenue.productId).revenueMinor += revenue.amountMinor;
  }

  let otherExpenseMinor = 0;
  let unallocatedManual = 0;
  const companyCategories = new Map<string, number>();
  for (const expense of expenses) {
    assertIntegerMinor(expense.amountMinor, "Expense");
    const sliceSum = sumSlices(expense.allocations, expense.amountMinor, `Expense ${expense.id}`, warnings, (slice) => {
      const bucket = bucketOf(products, slice.productId);
      bucket.otherExpenseMinor += slice.amountMinor;
      addMap(bucket.categories, expense.categoryId, slice.amountMinor);
    });
    otherExpenseMinor += expense.amountMinor;
    unallocatedManual += expense.amountMinor - sliceSum;
    addMap(companyCategories, expense.categoryId, expense.amountMinor);
  }

  let marketingCostMinor = 0;
  let unallocatedMarketing = 0;
  for (const item of marketing) {
    assertIntegerMinor(item.amountMinor, "Marketing cost");
    const sliceSum = sumSlices(item.allocations, item.amountMinor, `Marketing cost ${item.id}`, warnings, (slice) => {
      const bucket = bucketOf(products, slice.productId);
      bucket.marketingCostMinor += slice.amountMinor;
    });
    marketingCostMinor += item.amountMinor;
    unallocatedMarketing += item.amountMinor - sliceSum;
  }

  let aiCostMinor = 0;
  let unallocatedAi = 0;
  for (const item of ai) {
    assertIntegerMinor(item.amountMinor, "AI cost");
    const sliceSum = sumSlices(item.allocations, item.amountMinor, `AI cost ${item.id}`, warnings, (slice) => {
      const bucket = bucketOf(products, slice.productId);
      bucket.aiCostMinor += slice.amountMinor;
    });
    aiCostMinor += item.amountMinor;
    unallocatedAi += item.amountMinor - sliceSum;
  }

  let infrastructureCostMinor = 0;
  let unallocatedInfra = 0;
  const companyInfra = new Map<string, number>();
  for (const item of infrastructure) {
    assertIntegerMinor(item.amountMinor, "Infrastructure");
    const sliceSum = sumSlices(item.allocations, item.amountMinor, `Infrastructure ${item.id}`, warnings, (slice) => {
      const bucket = bucketOf(products, slice.productId);
      bucket.infrastructureCostMinor += slice.amountMinor;
      addMap(bucket.infra, item.infraCategory, slice.amountMinor);
    });
    infrastructureCostMinor += item.amountMinor;
    unallocatedInfra += item.amountMinor - sliceSum;
    addMap(companyInfra, item.infraCategory, item.amountMinor);
  }

  const allocationIds = new Set<string>();
  let allocatedEmployeeCostMinor = 0;
  let allocationCost = 0;
  for (const allocation of input.employeeAllocations) {
    if (allocationIds.has(allocation.employeeId)) {
      warnings.push(`Employee ${allocation.employeeId} has more than one allocation in this period.`);
    }
    allocationIds.add(allocation.employeeId);
    assertIntegerMinor(allocation.monthlyCostMinor, "Employee cost");
    if (allocation.monthlyCostMinor < 0) throw new FinanceInputError("Negative employee cost is not allowed.");
    const sliceSum = sumSlices(
      allocation.allocations,
      allocation.monthlyCostMinor,
      `Employee allocation ${allocation.employeeId}`,
      warnings,
      (slice) => {
        bucketOf(products, slice.productId).employeeCostMinor += slice.amountMinor;
      },
    );
    allocationCost += allocation.monthlyCostMinor;
    allocatedEmployeeCostMinor += sliceSum;
  }

  let accruedUnallocated = 0;
  if (input.accrueUnallocatedEmployees) {
    for (const employee of input.employees) {
      if (employee.employmentStatus !== "active" || allocationIds.has(employee.id)) continue;
      assertIntegerMinor(employee.monthlyCostMinor, "Employee cost");
      if (employee.monthlyCostMinor < 0) throw new FinanceInputError("Negative employee cost is not allowed.");
      accruedUnallocated += employee.monthlyCostMinor;
    }
  }

  const totalEmployeeCostMinor = allocationCost + accruedUnallocated;
  const unallocatedEmployeeCostMinor = totalEmployeeCostMinor - allocatedEmployeeCostMinor;
  const employeeCostMinor = totalEmployeeCostMinor;
  const unallocatedExpenseMinor = unallocatedManual + unallocatedInfra + unallocatedMarketing + unallocatedAi + unallocatedEmployeeCostMinor;
  const expenseMinor = employeeCostMinor + infrastructureCostMinor + otherExpenseMinor + marketingCostMinor + aiCostMinor;
  const netContributionMinor = revenueMinor - expenseMinor;

  const expenseByCategory: CategoryAmount[] = [
    { categoryId: "employee_costs", amountMinor: employeeCostMinor },
    { categoryId: "infrastructure", amountMinor: infrastructureCostMinor },
    { categoryId: "marketing_costs", amountMinor: marketingCostMinor },
    { categoryId: "ai_costs", amountMinor: aiCostMinor },
    ...categoryTotals(companyCategories),
  ].filter((category) => category.amountMinor !== 0);

  const figures: ProductFigures[] = [...products.entries()].map(([productId, bucket]) => {
    const productExpense = bucket.employeeCostMinor + bucket.infrastructureCostMinor + bucket.marketingCostMinor + bucket.aiCostMinor + bucket.otherExpenseMinor;
    const contribution = bucket.revenueMinor - productExpense;
    const categories: CategoryAmount[] = [
      { categoryId: "employee_costs", amountMinor: bucket.employeeCostMinor },
      { categoryId: "infrastructure", amountMinor: bucket.infrastructureCostMinor },
      { categoryId: "marketing_costs", amountMinor: bucket.marketingCostMinor },
      { categoryId: "ai_costs", amountMinor: bucket.aiCostMinor },
      ...categoryTotals(bucket.categories),
    ].filter((category) => category.amountMinor !== 0);
    return {
      productId,
      revenueMinor: bucket.revenueMinor,
      expenseMinor: productExpense,
      employeeCostMinor: bucket.employeeCostMinor,
      infrastructureCostMinor: bucket.infrastructureCostMinor,
      marketingCostMinor: bucket.marketingCostMinor,
      aiCostMinor: bucket.aiCostMinor,
      otherExpenseMinor: bucket.otherExpenseMinor,
      netContributionMinor: contribution,
      marginBps: ratioBps(contribution, bucket.revenueMinor),
      expenseRatioBps: ratioBps(productExpense, bucket.revenueMinor),
      revenueContributionBps: ratioBps(bucket.revenueMinor, revenueMinor),
      expenseByCategory: categories,
      infraByCategory: infraTotals(bucket.infra),
    };
  });

  const productRevenue = figures.reduce((sum, figure) => sum + figure.revenueMinor, 0);
  const productExpense = figures.reduce((sum, figure) => sum + figure.expenseMinor, 0);
  if (productRevenue !== revenueMinor) warnings.push("Company revenue does not equal the sum of product revenue.");
  if (productExpense + unallocatedExpenseMinor !== expenseMinor) {
    warnings.push("Company expenses do not equal the sum of product expenses plus unallocated expenses.");
  }
  for (const figure of figures) {
    if (figure.revenueMinor - figure.expenseMinor !== figure.netContributionMinor) {
      warnings.push(`Product ${figure.productId} contribution does not equal revenue minus expenses.`);
    }
  }

  return {
    revenueMinor,
    expenseMinor,
    employeeCostMinor,
    infrastructureCostMinor,
    marketingCostMinor,
    aiCostMinor,
    otherExpenseMinor,
    unallocatedExpenseMinor,
    netContributionMinor,
    marginBps: ratioBps(netContributionMinor, revenueMinor),
    expenseRatioBps: ratioBps(expenseMinor, revenueMinor),
    activeProductCount: input.activeProductCount,
    employeeCount: input.employees.reduce((sum, employee) => sum + employeeHeadcount(employee), 0),
    activeEmployeeCount: input.employees.filter((employee) => employee.employmentStatus === "active").reduce((sum, employee) => sum + employeeHeadcount(employee), 0),
    totalEmployeeCostMinor,
    allocatedEmployeeCostMinor,
    unallocatedEmployeeCostMinor,
    allocationCompletionBps: ratioBps(allocatedEmployeeCostMinor, totalEmployeeCostMinor),
    infraByCategory: infraTotals(companyInfra),
    expenseByCategory,
    products: figures,
    reconciliationWarnings: warnings,
  };
}

function employeeHeadcount(employee: LedgerEmployee): number {
  return Number.isInteger(employee.headcount) && (employee.headcount ?? 0) > 0 ? employee.headcount ?? 1 : 1;
}

function postedUnique<T extends { id: string; status: "posted" | "void" }>(rows: T[], label: string, warnings: string[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (row.status !== "posted") continue;
    if (seen.has(row.id)) {
      warnings.push(`Duplicate ${label} ${row.id} was ignored after the first copy.`);
      continue;
    }
    seen.add(row.id);
    unique.push(row);
  }
  return unique;
}

function sumSlices(
  slices: LedgerSlice[],
  amountMinor: number,
  label: string,
  warnings: string[],
  assign: (slice: LedgerSlice) => void,
): number {
  let sum = 0;
  const seen = new Set<string>();
  for (const slice of slices) {
    assertIntegerMinor(slice.amountMinor, "Allocation");
    if (seen.has(slice.productId)) warnings.push(`${label} allocates to ${slice.productId} more than once.`);
    seen.add(slice.productId);
    sum += slice.amountMinor;
    assign(slice);
  }
  if ((amountMinor >= 0 && sum > amountMinor) || (amountMinor < 0 && sum < amountMinor)) {
    warnings.push(`${label} allocations exceed the recorded amount.`);
  }
  return sum;
}

export function productView(company: SummaryBody, productId: string): SummaryBody {
  const figure = company.products.find((item) => item.productId === productId);
  if (!figure) {
    return {
      ...company,
      revenueMinor: 0,
      expenseMinor: 0,
      employeeCostMinor: 0,
      infrastructureCostMinor: 0,
      marketingCostMinor: 0,
      aiCostMinor: 0,
      otherExpenseMinor: 0,
      unallocatedExpenseMinor: 0,
      netContributionMinor: 0,
      marginBps: null,
      expenseRatioBps: null,
      activeProductCount: 0,
      totalEmployeeCostMinor: 0,
      allocatedEmployeeCostMinor: 0,
      unallocatedEmployeeCostMinor: 0,
      allocationCompletionBps: null,
      infraByCategory: [],
      expenseByCategory: [],
      products: [],
      reconciliationWarnings: [],
    };
  }
  return {
    ...company,
    revenueMinor: figure.revenueMinor,
    expenseMinor: figure.expenseMinor,
    employeeCostMinor: figure.employeeCostMinor,
    infrastructureCostMinor: figure.infrastructureCostMinor,
    marketingCostMinor: figure.marketingCostMinor,
    aiCostMinor: figure.aiCostMinor,
    otherExpenseMinor: figure.otherExpenseMinor,
    unallocatedExpenseMinor: 0,
    netContributionMinor: figure.netContributionMinor,
    marginBps: figure.marginBps,
    expenseRatioBps: figure.expenseRatioBps,
    activeProductCount: 1,
    employeeCount: 0,
    activeEmployeeCount: 0,
    totalEmployeeCostMinor: figure.employeeCostMinor,
    allocatedEmployeeCostMinor: figure.employeeCostMinor,
    unallocatedEmployeeCostMinor: 0,
    allocationCompletionBps: figure.employeeCostMinor === 0 ? null : 10_000,
    infraByCategory: figure.infraByCategory,
    expenseByCategory: figure.expenseByCategory,
    products: [figure],
    reconciliationWarnings: [],
  };
}

export function summaryDocId(currency: string, period: string, productId: string | null): string {
  const normalized = currency.toUpperCase();
  return productId ? `${normalized}_${period}_${productId}` : `${normalized}_${period}_company`;
}

export function summaryInputFromPlain(input: {
  revenues: LedgerRevenue[];
  expenses: LedgerExpense[];
  marketing?: LedgerExpense[];
  ai?: LedgerExpense[];
  infrastructure: LedgerInfrastructure[];
  employeeAllocations: LedgerEmployeeAllocation[];
  employees: LedgerEmployee[];
  products: { id: string; status: string; archived: boolean }[];
  financialPeriod: string;
  now?: Date;
}): SummaryInput {
  return {
    revenues: input.revenues,
    expenses: input.expenses,
    marketing: input.marketing ?? [],
    ai: input.ai ?? [],
    infrastructure: input.infrastructure,
    employeeAllocations: input.employeeAllocations,
    employees: input.employees,
    productIds: input.products.map((product) => product.id),
    activeProductCount: input.products.filter((product) => product.status === "active" && !product.archived).length,
    accrueUnallocatedEmployees: input.financialPeriod === currentPeriod(input.now),
  };
}
