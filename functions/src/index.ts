import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onDocumentWrittenWithAuthContext } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getFirestore } from "firebase-admin/firestore";
import { changeAction, changedKeys, writeAuditLog } from "./audit";
import { beforeAccountCreated, beforeAccountSignedIn, completeUserMapping, completeViewerProvision, recordFailedLogin, recordLogout } from "./auth";
import { assertAppCheck, callableSecurity, requireVerifiedEmail } from "./callable-auth";
import { recomputePeriod } from "./recompute";
import { openReportingMonths } from "./open-month";
import { generateRecurringAiCosts, generateRecurringExpenses, generateRecurringMarketingCosts } from "./recurring";
import { createManagedUser, deleteManagedUser, listManagedUsers, requireActiveAppUser, setManagedUserStatus, updateManagedUser } from "./user-management";
import { deleteCategory } from "./categories";

export { beforeAccountCreated, beforeAccountSignedIn, completeUserMapping, completeViewerProvision, createManagedUser, deleteCategory, deleteManagedUser, listManagedUsers, recordFailedLogin, recordLogout, setManagedUserStatus, updateManagedUser };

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

async function auditWrite(
  collection: string,
  documentId: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
  actor = "",
  authType = "",
) {
  const data = after ?? before ?? {};
  const productIds = Array.isArray(data.productIds) ? data.productIds.filter((item): item is string => typeof item === "string") : typeof data.productId === "string" ? [data.productId] : [];
  await writeAuditLog({
    action: changeAction(before, after),
    collection,
    documentId,
    productIds,
    financialPeriod: typeof data.financialPeriod === "string" ? data.financialPeriod : "",
    actor,
    authType,
    changedKeys: changedKeys(before, after),
  });
}

export const onRevenueWritten = onDocumentWrittenWithAuthContext("revenue/{id}", async (event) => {
  await auditWrite("revenue", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  await refresh(event.data?.before.data(), event.data?.after.data());
});
export const onExpenseWritten = onDocumentWrittenWithAuthContext("expenses/{id}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  await auditWrite("expenses", event.params.id, before, after, event.authId, event.authType);
  const data = after ?? before ?? {};
  const productIds = Array.isArray(data.productIds) ? data.productIds.filter((item): item is string => typeof item === "string") : [];
  if (productIds.length > 0) {
    await getFirestore().collection("expense_audit").add({
      expenseId: event.params.id,
      action: changeAction(before, after),
      actor: event.authId ?? "server",
      at: new Date().toISOString(),
      scope: "record",
      financialPeriod: typeof data.financialPeriod === "string" ? data.financialPeriod : "",
      productIds,
    });
  }
  await refresh(before, after);
  if (after?.costType === "recurring" && (!after.recurringSourceId || after.recurringSourceId === event.params.id)) {
    await generateRecurringExpenses(currentFinancialPeriod());
  }
});

export const generateMonthlyRecurringExpenses = onSchedule(
  { schedule: "15 0 1 * *", timeZone: "Asia/Kolkata", region: "asia-south1" },
  async () => {
    await openReportingMonths(currentFinancialPeriod());
  },
);

export const openReportingMonth = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const uid = requireVerifiedEmail(request);
  const profile = await requireActiveAppUser(uid, typeof request.auth?.token.email === "string" ? request.auth.token.email : "");
  const role = profile.role;
  if (role !== "admin" && role !== "hr_finance") {
    throw new HttpsError("permission-denied", "Only Admin and HR / Finance can open a reporting month.");
  }
  const created = await openReportingMonths(currentFinancialPeriod());
  return { created };
});
export const onMarketingCostWritten = onDocumentWrittenWithAuthContext("marketing_costs/{id}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  await auditWrite("marketing_costs", event.params.id, before, after, event.authId, event.authType);
  await refresh(before, after);
  if (after?.costType === "recurring" && (!after.recurringSourceId || after.recurringSourceId === event.params.id)) {
    await generateRecurringMarketingCosts(currentFinancialPeriod());
  }
});
export const onAiCostWritten = onDocumentWrittenWithAuthContext("ai_costs/{id}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  await auditWrite("ai_costs", event.params.id, before, after, event.authId, event.authType);
  await refresh(before, after);
  if (after?.costType === "recurring" && (!after.recurringSourceId || after.recurringSourceId === event.params.id)) {
    await generateRecurringAiCosts(currentFinancialPeriod());
  }
});
export const onInfrastructureWritten = onDocumentWrittenWithAuthContext("infrastructure_costs/{id}", async (event) => {
  await auditWrite("infrastructure_costs", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  await refresh(event.data?.before.data(), event.data?.after.data());
});
export const onAllocationWritten = onDocumentWrittenWithAuthContext("employee_allocations/{id}", async (event) => {
  await auditWrite("employee_allocations", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  await refresh(event.data?.before.data(), event.data?.after.data());
});
export const onCommonEmployeeCostWritten = onDocumentWrittenWithAuthContext("common_employee_costs/{id}", async (event) => {
  await auditWrite("common_employee_costs", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  await refresh(event.data?.before.data(), event.data?.after.data());
});

export const onProductWritten = onDocumentWrittenWithAuthContext("products/{id}", async (event) => {
  await auditWrite("products", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  const period = new Date();
  const financialPeriod = `${period.getFullYear()}-${String(period.getMonth() + 1).padStart(2, "0")}`;
  await recomputePeriod("USD", financialPeriod);
});

export const onEmployeeWritten = onDocumentWrittenWithAuthContext("employees/{id}", async (event) => {
  await auditWrite("employees", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
  const data = event.data?.after.data() ?? event.data?.before.data();
  const currency = typeof data?.currency === "string" ? data.currency : "USD";
  const period = new Date();
  const financialPeriod = `${period.getFullYear()}-${String(period.getMonth() + 1).padStart(2, "0")}`;
  await recomputePeriod(currency, financialPeriod);
});

export const onUserWritten = onDocumentWrittenWithAuthContext("users/{id}", async (event) => {
  await auditWrite("users", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
});

export const onManagedUserWritten = onDocumentWrittenWithAuthContext("managed_users/{id}", async (event) => {
  await auditWrite("managed_users", event.params.id, event.data?.before.data(), event.data?.after.data(), event.authId, event.authType);
});

export const recomputePeriodCallable = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const uid = requireVerifiedEmail(request);
  const currency = typeof request.data?.currency === "string" ? request.data.currency : "";
  const period = typeof request.data?.period === "string" ? request.data.period : "";
  if (!/^[A-Z]{3}$/.test(currency) || !/^[0-9]{4}-[0-9]{2}$/.test(period)) {
    throw new HttpsError("invalid-argument", "Currency and month are required.");
  }
  const profile = await requireActiveAppUser(uid, typeof request.auth?.token.email === "string" ? request.auth.token.email : "");
  const role = profile.role;
  if (role !== "admin" && role !== "hr_finance") {
    throw new HttpsError("permission-denied", "Only Admin and HR / Finance can recalculate a month.");
  }
  await recomputePeriod(currency, period);
  return { ok: true };
});
