import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { recomputePeriod } from "./recompute";
import { generateRecurringExpenses } from "./recurring";

function currentFinancialPeriod(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

initializeApp();
setGlobalOptions({ region: "asia-south1", maxInstances: 10 });

interface PeriodDoc {
  currency?: unknown;
  financialPeriod?: unknown;
}

async function refresh(before: PeriodDoc | undefined, after: PeriodDoc | undefined) {
  const keys = new Set<string>();
  for (const data of [before, after]) {
    if (typeof data?.currency === "string" && typeof data.financialPeriod === "string") {
      keys.add(`${data.currency}|${data.financialPeriod}`);
    }
  }
  for (const key of keys) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
}

export const onRevenueWritten = onDocumentWritten("revenue/{id}", (event) =>
  refresh(event.data?.before.data(), event.data?.after.data()),
);
export const onExpenseWritten = onDocumentWritten("expenses/{id}", async (event) => {
  await refresh(event.data?.before.data(), event.data?.after.data());
  const after = event.data?.after.data();
  if (after?.costType === "recurring" && (!after.recurringSourceId || after.recurringSourceId === event.params.id)) {
    await generateRecurringExpenses(currentFinancialPeriod());
  }
});

export const generateMonthlyRecurringExpenses = onSchedule(
  { schedule: "15 0 1 * *", timeZone: "Asia/Kolkata", region: "asia-south1" },
  async () => {
    await generateRecurringExpenses(currentFinancialPeriod());
  },
);
export const onInfrastructureWritten = onDocumentWritten("infrastructure_costs/{id}", (event) =>
  refresh(event.data?.before.data(), event.data?.after.data()),
);
export const onAllocationWritten = onDocumentWritten("employee_allocations/{id}", (event) =>
  refresh(event.data?.before.data(), event.data?.after.data()),
);

export const onProductWritten = onDocumentWritten("products/{id}", async () => {
  const period = new Date();
  const financialPeriod = `${period.getFullYear()}-${String(period.getMonth() + 1).padStart(2, "0")}`;
  await recomputePeriod("USD", financialPeriod);
});

export const onEmployeeWritten = onDocumentWritten("employees/{id}", async (event) => {
  const data = event.data?.after.data() ?? event.data?.before.data();
  const currency = typeof data?.currency === "string" ? data.currency : "USD";
  const period = new Date();
  const financialPeriod = `${period.getFullYear()}-${String(period.getMonth() + 1).padStart(2, "0")}`;
  await recomputePeriod(currency, financialPeriod);
});
