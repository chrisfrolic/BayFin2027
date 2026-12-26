import { visibleAllocations, type AllocationDisplaySlice } from "@/lib/allocation-display";

export function AllocationPills({
  allocations,
  productName,
  emptyLabel = "Not allocated",
}: {
  allocations: AllocationDisplaySlice[];
  productName: (id: string) => string;
  emptyLabel?: string;
}) {
  const visible = visibleAllocations(allocations);
  if (visible.length === 0) return <span className="text-[#667085]">{emptyLabel}</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {visible.map((item) => (
        <span key={item.productId} className="inline-flex items-center rounded-md border border-[#E6E8EF] bg-[#F8F9FC] px-2 py-0.5 text-xs leading-5 whitespace-nowrap text-[#344054]">
          {productName(item.productId)}
          {item.percentBps != null ? ` ${(item.percentBps / 100).toFixed(0)}%` : ""}
        </span>
      ))}
    </div>
  );
}
