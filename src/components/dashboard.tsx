import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { formatBps, formatDelta, formatMoney, percentChangeBps, ratioBps } from "@shared/money";
import { cn } from "@/lib/utils";

export function DashboardPanel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("dash-panel h-full min-w-0", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="dash-title">{title}</h2>
          {description ? <p className="dash-desc">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function InsightStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="dash-stat">
      <dt className="dash-stat-label">{label}</dt>
      <dd className="dash-stat-value">{value}</dd>
    </div>
  );
}

export function DashboardTable({ children, minWidth = 720 }: { children: ReactNode; minWidth?: number }) {
  const widthClass = minWidth >= 860 ? "dash-table-wide" : minWidth >= 760 ? "dash-table-medium" : minWidth <= 420 ? "dash-table-narrow" : "dash-table-default";
  return (
    <div className="dash-table-wrap">
      <table className={`dash-table ${widthClass}`}>
        {children}
      </table>
    </div>
  );
}

export function CategoryShareTable({
  rows,
  currency,
  priorRows,
}: {
  rows: { id: string; label: string; amountMinor: number }[];
  currency: string;
  priorRows?: { id: string; amountMinor: number }[];
}) {
  const total = rows.reduce((sum, row) => sum + row.amountMinor, 0);
  const prior = new Map((priorRows ?? []).map((row) => [row.id, row.amountMinor]));
  if (rows.length === 0) return <p className="dash-muted">No posted amounts for this period.</p>;
  return (
    <DashboardTable minWidth={420}>
      <thead>
        <tr>
          <th>Category</th>
          <th className="num">Amount</th>
          <th className="num">% of total</th>
          <th className="num">vs prior</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const previous = prior.get(row.id);
          const delta = previous == null ? null : percentChangeBps(row.amountMinor, previous);
          return (
            <tr key={row.id}>
              <td className="text-[#344054]">{row.label}</td>
              <td className="num">{formatMoney(row.amountMinor, currency)}</td>
              <td className="num text-[#667085]">{formatBps(ratioBps(row.amountMinor, total))}</td>
              <td className={cn("num text-xs font-medium", delta == null || delta === 0 ? "text-[#667085]" : delta < 0 ? "text-emerald-700" : "text-rose-700")}>
                {formatDelta(delta)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </DashboardTable>
  );
}

export function AlertList({
  items,
}: {
  items: { id: string; tone: "warning" | "info" | "positive"; title: string; detail: string }[];
}) {
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm leading-6 text-[#667085]">
        <CheckCircle2 className="size-4 text-emerald-700" />
        No financial alerts for this period.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id} className="flex gap-2.5 rounded-xl border border-[#E6E8EF] px-3 py-2.5">
          {item.tone === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" /> : null}
          {item.tone === "info" ? <Info className="mt-0.5 size-4 shrink-0 text-[#6D28D9]" /> : null}
          {item.tone === "positive" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" /> : null}
          <div className="min-w-0">
            <p className="text-sm font-medium leading-5 text-[#12141A]">{item.title}</p>
            <p className="text-xs leading-5 text-[#667085]">{item.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
