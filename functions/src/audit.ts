import { getFirestore } from "firebase-admin/firestore";

interface AuditInput {
  action: string;
  collection: string;
  documentId: string;
  productIds?: string[];
  financialPeriod?: string;
  actor?: string;
  authType?: string;
  changedKeys?: string[];
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  await getFirestore().collection("audit_logs").add({
    action: input.action,
    collection: input.collection,
    documentId: input.documentId,
    productIds: input.productIds ?? [],
    financialPeriod: input.financialPeriod ?? "",
    actor: input.actor ?? "",
    authType: input.authType ?? "",
    changedKeys: input.changedKeys ?? [],
    at: new Date().toISOString(),
    source: "server",
  });
}

export function changeAction(before: unknown, after: unknown): "create" | "update" | "delete" {
  if (!before && after) return "create";
  if (before && !after) return "delete";
  return "update";
}

export function changedKeys(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((key) => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key])).sort();
}
