import { getFirestore } from "firebase-admin/firestore";
import { buildRecurringOccurrence, isRecurringSource, periodsToGenerate, recurringOccurrenceId } from "../../shared/recurring-expenses";
import type { ExpenseRecord } from "../../shared/types";
import { recomputePeriod } from "./recompute";

export async function generateRecurringExpenses(throughPeriod: string): Promise<number> {
  const db = getFirestore();
  const snap = await db.collection("expenses").where("costType", "==", "recurring").get();
  const now = new Date().toISOString();
  let created = 0;
  const touched = new Set<string>();
  for (const item of snap.docs) {
    const source = { id: item.id, ...(item.data() as Omit<ExpenseRecord, "id">) };
    if (!isRecurringSource(source)) continue;
    for (const period of periodsToGenerate(source, throughPeriod)) {
      const id = recurringOccurrenceId(source.id, period);
      const existing = await db.collection("expenses").doc(id).get();
      if (existing.exists) continue;
      const next = buildRecurringOccurrence(source, period, "system", now);
      const batch = db.batch();
      const payload = { ...next };
      delete (payload as { id?: string }).id;
      batch.set(db.collection("expenses").doc(id), payload);
      for (const slice of next.allocations) {
        batch.set(db.collection("expense_lines").doc(`${id}_${slice.productId}`), {
          expenseId: id,
          productId: slice.productId,
          categoryId: next.categoryId,
          name: next.name,
          amountMinor: slice.amountMinor,
          totalAmountMinor: next.amountMinor,
          currency: next.currency,
          transactionDate: next.transactionDate,
          financialPeriod: next.financialPeriod,
          vendor: next.vendor,
          description: next.description,
          illustrative: next.illustrative,
          status: "posted",
          costType: "recurring",
        });
      }
      await batch.commit();
      created += 1;
      touched.add(`${next.currency}|${period}`);
    }
  }
  for (const key of touched) {
    const separator = key.indexOf("|");
    await recomputePeriod(key.slice(0, separator), key.slice(separator + 1));
  }
  return created;
}
