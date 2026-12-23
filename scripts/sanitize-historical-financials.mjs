#!/usr/bin/env node
/**
 * Dry-run by default. Rewrites historical product-readable lines so:
 * - expense_lines / infrastructure_lines / marketing_cost_lines store totalAmountMinor = amountMinor
 * - employee_cost_lines drop percentBps
 *
 * Production writes are refused. Emulator apply requires FIRESTORE_EMULATOR_HOST.
 * Production read-only dry-run requires --production-read-only and
 * --i-approve-production-read. That mode never writes.
 */
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const apply = process.argv.includes("--apply");
const productionReadOnly = process.argv.includes("--production-read-only");
const productionReadApproved = process.argv.includes("--i-approve-production-read");
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "bayfin2027";
const emulator = process.env.FIRESTORE_EMULATOR_HOST;

if (productionReadOnly) {
  if (apply) {
    console.error("Refusing to apply during a production read-only dry-run.");
    process.exit(1);
  }
  if (!productionReadApproved) {
    console.error("Refusing production read. Pass --i-approve-production-read only after operator approval.");
    process.exit(1);
  }
  if (emulator) {
    console.error("Refusing mixed mode. Unset FIRESTORE_EMULATOR_HOST for a production read-only dry-run.");
    process.exit(1);
  }
  if (projectId !== "bayfin2027") {
    console.error("Production read-only dry-run is limited to project bayfin2027.");
    process.exit(1);
  }
} else if (!emulator) {
  console.error("Refusing to connect. Set FIRESTORE_EMULATOR_HOST, or use the approved production read-only flags.");
  process.exit(1);
}

if (apply && !emulator) {
  console.error("Refusing to apply outside the Firestore emulator.");
  process.exit(1);
}

initializeApp({ projectId });
const db = getFirestore();

function shareUpdate(data) {
  const updates = {};
  if (typeof data.amountMinor === "number" && data.totalAmountMinor !== data.amountMinor) {
    updates.totalAmountMinor = data.amountMinor;
  }
  return updates;
}

async function parentEvidence(parentCollection, parentId, productId, lineAmount) {
  if (!parentId) {
    return { parentFound: false, parentAmountMinor: null, parentSliceAmountMinor: null, inconsistency: "missing parent id" };
  }
  const parent = await db.collection(parentCollection).doc(parentId).get();
  if (!parent.exists) {
    return { parentFound: false, parentAmountMinor: null, parentSliceAmountMinor: null, inconsistency: "parent missing" };
  }
  const data = parent.data() ?? {};
  const allocations = Array.isArray(data.allocations) ? data.allocations : [];
  const slice = allocations.find((item) => item && item.productId === productId);
  const sliceAmount = typeof slice?.amountMinor === "number" ? slice.amountMinor : null;
  let inconsistency = "";
  if (sliceAmount == null) inconsistency = "product slice missing on parent";
  else if (typeof lineAmount === "number" && sliceAmount !== lineAmount) inconsistency = "line amount does not match parent slice";
  return {
    parentFound: true,
    parentAmountMinor: typeof data.amountMinor === "number" ? data.amountMinor : null,
    parentSliceAmountMinor: sliceAmount,
    inconsistency,
  };
}

async function scanLines(collection, parentCollection, parentField) {
  const snap = await db.collection(collection).get();
  const affected = [];
  const inconsistencies = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    const parent = await parentEvidence(parentCollection, data[parentField], data.productId, data.amountMinor);
    if (parent.inconsistency) {
      inconsistencies.push({
        collection,
        id: doc.id,
        productId: data.productId ?? "",
        financialPeriod: data.financialPeriod ?? "",
        lineAmountMinor: data.amountMinor ?? null,
        ...parent,
      });
    }
    const updates = shareUpdate(data);
    if (Object.keys(updates).length === 0) continue;
    affected.push({
      collection,
      id: doc.id,
      productId: data.productId ?? "",
      financialPeriod: data.financialPeriod ?? "",
      parentId: data[parentField] ?? "",
      parentAmountMinor: parent.parentAmountMinor,
      current: { amountMinor: data.amountMinor ?? null, totalAmountMinor: data.totalAmountMinor ?? null },
      proposed: { amountMinor: data.amountMinor ?? null, totalAmountMinor: data.amountMinor ?? null },
    });
    if (apply) await doc.ref.update(updates);
  }
  return { total: snap.size, affected, inconsistencies };
}

async function scanEmployeeLines() {
  const snap = await db.collection("employee_cost_lines").get();
  const affected = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.percentBps == null) continue;
    affected.push({
      collection: "employee_cost_lines",
      id: doc.id,
      productId: data.productId ?? "",
      financialPeriod: data.financialPeriod ?? "",
      current: { amountMinor: data.amountMinor ?? null, percentBps: data.percentBps },
      proposed: { amountMinor: data.amountMinor ?? null, percentBps: null },
    });
    if (apply) await doc.ref.update({ percentBps: FieldValue.delete() });
  }
  return { total: snap.size, affected };
}

const expense = await scanLines("expense_lines", "expenses", "expenseId");
const infrastructure = await scanLines("infrastructure_lines", "infrastructure_costs", "infrastructureId");
const marketing = await scanLines("marketing_cost_lines", "marketing_costs", "marketingCostId");
const employees = await scanEmployeeLines();
const affected = [...expense.affected, ...infrastructure.affected, ...marketing.affected, ...employees.affected];
const inconsistencies = [...expense.inconsistencies, ...infrastructure.inconsistencies, ...marketing.inconsistencies];

console.log(JSON.stringify({
  mode: apply ? "apply-emulator" : productionReadOnly ? "production-read-only" : "dry-run",
  projectId,
  emulator: emulator ?? null,
  writes: apply === true,
  totals: {
    expense_lines: expense.total,
    infrastructure_lines: infrastructure.total,
    marketing_cost_lines: marketing.total,
    employee_cost_lines: employees.total,
    documentsRequiringUpdates: affected.length,
    parentInconsistencies: inconsistencies.length,
  },
  affected,
  inconsistencies,
}, null, 2));
