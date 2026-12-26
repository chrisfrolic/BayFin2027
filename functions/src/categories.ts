import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  CATEGORY_IN_USE_MESSAGE,
  CATEGORY_IN_USE_REASON,
  categoryRecordCollections,
  categorySeriesCollections,
  isCategoryKind,
  type CategoryKind,
} from "../../shared/categories";
import { infrastructureCategoryUsageIds } from "../../shared/infrastructure-categories";
import { assertAppCheck, callableSecurity, requireVerifiedEmail } from "./callable-auth";
import { requireActiveAppUser } from "./user-management";

async function requireAdmin(uid: string, email: string): Promise<void> {
  const profile = await requireActiveAppUser(uid, email);
  if (profile.role !== "admin") {
    throw new HttpsError("permission-denied", "Only Admin can manage categories.");
  }
}

async function collectionUsesCategory(collection: string, field: string, categoryId: string): Promise<boolean> {
  const snap = await getFirestore().collection(collection).where(field, "==", categoryId).limit(1).get();
  return !snap.empty;
}

async function summariesUseCategory(categoryId: string): Promise<boolean> {
  const snap = await getFirestore().collection("financial_summaries").get();
  return snap.docs.some((item) => {
    const rows = item.data().expenseByCategory;
    return Array.isArray(rows) && rows.some((row) => row && typeof row === "object" && (row as { categoryId?: unknown }).categoryId === categoryId);
  });
}

async function summariesUseInfrastructureCategory(categoryIds: string[]): Promise<boolean> {
  const snap = await getFirestore().collection("financial_summaries").get();
  return snap.docs.some((item) => {
    const rows = item.data().infraByCategory;
    return Array.isArray(rows) && rows.some((row) => row && typeof row === "object" && categoryIds.includes(String((row as { category?: unknown }).category ?? "")));
  });
}

export async function categoryInUse(kind: CategoryKind, categoryId: string): Promise<boolean> {
  const ids = kind === "infrastructure_categories" ? infrastructureCategoryUsageIds(categoryId) : [categoryId];
  const field = kind === "infrastructure_categories" ? "infraCategory" : "categoryId";
  for (const collection of categoryRecordCollections(kind)) {
    for (const id of ids) {
      if (await collectionUsesCategory(collection, field, id)) return true;
    }
  }
  for (const collection of categorySeriesCollections(kind)) {
    if (await collectionUsesCategory(collection, "series.categoryId", categoryId)) return true;
  }
  if (kind === "expense_categories" && await summariesUseCategory(categoryId)) return true;
  if (kind === "infrastructure_categories" && await summariesUseInfrastructureCategory(ids)) return true;
  return false;
}

export const deleteCategory = onCall(callableSecurity, async (request) => {
  assertAppCheck(request);
  const uid = requireVerifiedEmail(request);
  await requireAdmin(uid, typeof request.auth?.token.email === "string" ? request.auth.token.email : "");

  const kind = request.data?.kind;
  const id = typeof request.data?.id === "string" ? request.data.id.trim() : "";
  if (!isCategoryKind(kind) || !id || id.length > 128) {
    throw new HttpsError("invalid-argument", "Choose a category to delete.");
  }

  const reference = getFirestore().collection(kind).doc(id);
  const existing = await reference.get();
  if (!existing.exists) throw new HttpsError("not-found", "That category is no longer available.");

  if (await categoryInUse(kind, id)) {
    throw new HttpsError("failed-precondition", CATEGORY_IN_USE_MESSAGE, { reason: CATEGORY_IN_USE_REASON });
  }
  if (await categoryInUse(kind, id)) {
    throw new HttpsError("failed-precondition", CATEGORY_IN_USE_MESSAGE, { reason: CATEGORY_IN_USE_REASON });
  }

  await reference.delete();
  return { ok: true, id, kind };
});
