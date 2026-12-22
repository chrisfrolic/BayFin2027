#!/usr/bin/env node
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Refusing to seed outside the Firestore emulator.");
  process.exit(1);
}

initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-bayiq" });
const db = getFirestore();
await db.collection("expenses").doc("exp-1").set({
  amountMinor: 40_000,
  allocations: [
    { productId: "bayengage", amountMinor: 20_000 },
    { productId: "bayreviews", amountMinor: 20_000 },
  ],
});
await db.collection("infrastructure_costs").doc("infra-1").set({
  amountMinor: 14_000,
  allocations: [
    { productId: "bayengage", amountMinor: 5_000 },
    { productId: "bayreviews", amountMinor: 9_000 },
  ],
});
await db.collection("expense_lines").doc("exp-1_bayengage").set({
  expenseId: "exp-1",
  productId: "bayengage",
  financialPeriod: "2026-12",
  amountMinor: 20_000,
  totalAmountMinor: 40_000,
});
await db.collection("infrastructure_lines").doc("infra-1_bayengage").set({
  infrastructureId: "infra-1",
  productId: "bayengage",
  financialPeriod: "2026-12",
  amountMinor: 5_000,
  totalAmountMinor: 14_000,
});
await db.collection("employee_cost_lines").doc("emp-1_2026-12_bayengage").set({
  productId: "bayengage",
  financialPeriod: "2026-12",
  amountMinor: 250_000,
  percentBps: 5_000,
});
console.log("seeded historical leak fixtures");
