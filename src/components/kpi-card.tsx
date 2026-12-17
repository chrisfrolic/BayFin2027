import type { ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { formatDelta } from "@shared/money";
import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  deltaBps,
  comparison,
  icon,
}: {
  label: string;
  value: string;
  deltaBps?: number | null;
  comparison?: string;
  icon: ReactNode;
}) {
  const direction = deltaBps == null ? "flat" : deltaBps > 0 ? "up" : deltaBps < 0 ? "down" : "flat";
  return (
    <article className="rounded-2xl border border-[#E6E8EF] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-[#667085]">{label}</p>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#F5F3FF] text-[#6D28D9]">{icon}</span>
      </div>
      <p className="mt-3 text-[28px] leading-none font-semibold tracking-tight text-[#12141A] tabular-nums">{value}</p>
      {comparison ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs">
          <span
            className={cn(
              "inline-flex items-center gap-1 font-medium",
              direction === "up" && "text-emerald-700",
              direction === "down" && "text-rose-700",
              direction === "flat" && "text-[#667085]",
            )}
          >
            {direction === "up" ? <TrendingUp className="size-3.5" /> : null}
            {direction === "down" ? <TrendingDown className="size-3.5" /> : null}
            {direction === "flat" ? <Minus className="size-3.5" /> : null}
            {formatDelta(deltaBps ?? null)}
          </span>
          <span className="text-[#98A2B3]">{comparison}</span>
        </p>
      ) : null}
    </article>
  );
}
