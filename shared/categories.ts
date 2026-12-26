export const CATEGORY_KINDS = ["revenue_categories", "expense_categories", "marketing_categories", "infrastructure_categories", "ai_categories"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const CATEGORY_IN_USE_MESSAGE =
  "This category is already used in existing transactions and cannot be deleted. You can disable it to prevent future use.";

export const CATEGORY_IN_USE_REASON = "category-in-use";

export function isCategoryKind(value: unknown): value is CategoryKind {
  return typeof value === "string" && (CATEGORY_KINDS as readonly string[]).includes(value);
}

export function categoryRecordCollections(kind: CategoryKind): string[] {
  if (kind === "revenue_categories") return ["revenue"];
  if (kind === "expense_categories") return ["expenses", "expense_lines"];
  if (kind === "infrastructure_categories") return ["infrastructure_costs", "infrastructure_lines"];
  if (kind === "ai_categories") return ["ai_costs", "ai_cost_lines"];
  return ["marketing_costs", "marketing_cost_lines"];
}

export function categorySeriesCollections(kind: CategoryKind): string[] {
  if (kind === "expense_categories") return ["expenses"];
  if (kind === "marketing_categories") return ["marketing_costs"];
  if (kind === "ai_categories") return ["ai_costs"];
  return [];
}

export function categoryNameTaken(
  categories: { id: string; name: string }[],
  name: string,
  exceptId?: string,
): boolean {
  const needle = name.trim().toLowerCase();
  if (!needle) return false;
  return categories.some((item) => item.id !== exceptId && item.name.trim().toLowerCase() === needle);
}

export function categorySelectable(
  category: { id: string; active: boolean } | undefined,
  categoryId: string,
  previousCategoryId?: string,
): boolean {
  if (!categoryId) return false;
  if (previousCategoryId && categoryId === previousCategoryId) return true;
  return Boolean(category && category.id === categoryId && category.active);
}
