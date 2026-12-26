import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/lib/utils";

export function uniqueFilterValues(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
}

export function CostFilterRow({
  search,
  onSearch,
  searchPlaceholder,
  category,
  onCategory,
  categories,
  vendor,
  onVendor,
  vendors,
  billingType,
  onBillingType,
  billingTypes,
  onClear,
  canClear,
}: {
  search: string;
  onSearch: (value: string) => void;
  searchPlaceholder: string;
  category: string;
  onCategory: (value: string) => void;
  categories: Array<{ id: string; name: string }>;
  vendor: string;
  onVendor: (value: string) => void;
  vendors: string[];
  billingType: string;
  onBillingType: (value: string) => void;
  billingTypes: Array<{ id: string; label: string }>;
  onClear: () => void;
  canClear: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        placeholder={searchPlaceholder}
        aria-label={searchPlaceholder}
        className={`${controlClass} max-w-xs`}
      />
      <select className={`${controlClass} max-w-48`} value={category} onChange={(event) => onCategory(event.target.value)} aria-label="All Categories">
        <option value="all">All Categories</option>
        {categories.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
      <select className={`${controlClass} max-w-40`} value={vendor} onChange={(event) => onVendor(event.target.value)} aria-label="All Vendors">
        <option value="all">All Vendors</option>
        {vendors.map((item) => (
          <option key={item} value={item}>{item}</option>
        ))}
      </select>
      <select className={`${controlClass} max-w-40`} value={billingType} onChange={(event) => onBillingType(event.target.value)} aria-label="All Billing Types">
        <option value="all">All Billing Types</option>
        {billingTypes.map((item) => (
          <option key={item.id} value={item.id}>{item.label}</option>
        ))}
      </select>
      {canClear ? (
        <Button type="button" variant="secondary" onClick={onClear}>Clear filters</Button>
      ) : null}
    </div>
  );
}

export function CostActionRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}
