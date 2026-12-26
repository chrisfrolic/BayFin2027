export interface AllocationDisplaySlice {
  productId: string;
  percentBps?: number;
  amountMinor?: number;
}

export function isVisibleAllocation(slice: AllocationDisplaySlice): boolean {
  if (slice.percentBps != null) return slice.percentBps > 0;
  if (slice.amountMinor != null) return slice.amountMinor !== 0;
  return Boolean(slice.productId);
}

export function visibleAllocations<T extends AllocationDisplaySlice>(allocations: T[]): T[] {
  return allocations.filter(isVisibleAllocation);
}

export function allocationDisplayLabel(
  allocations: AllocationDisplaySlice[],
  productName: (id: string) => string,
  options?: { empty?: string; separator?: string },
): string {
  const visible = visibleAllocations(allocations);
  if (visible.length === 0) return options?.empty ?? "Not allocated";
  return visible
    .map((item) => (item.percentBps != null ? `${productName(item.productId)} ${(item.percentBps / 100).toFixed(0)}%` : productName(item.productId)))
    .join(options?.separator ?? "; ");
}

export function allocatedProductListLabel(
  record: { allocations?: AllocationDisplaySlice[]; productIds?: string[]; productId?: string | null },
  productName: (id: string) => string,
  empty = "Unallocated",
): string {
  if (record.allocations && record.allocations.length > 0) {
    return allocationDisplayLabel(record.allocations, productName, { empty, separator: ", " });
  }
  const ids = (record.productIds ?? []).filter(Boolean);
  if (ids.length > 0) return ids.map(productName).join(", ");
  if (record.productId) return productName(record.productId);
  return empty;
}

export function allocatedProductNames(
  record: { allocations?: AllocationDisplaySlice[]; productIds?: string[] },
  productName: (id: string) => string,
): string {
  if (record.allocations && record.allocations.length > 0) {
    return visibleAllocations(record.allocations).map((slice) => productName(slice.productId)).join(", ");
  }
  return (record.productIds ?? []).map(productName).join(", ");
}
