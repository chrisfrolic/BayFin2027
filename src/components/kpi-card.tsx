import type { ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { formatDelta } from "@shared/money";
import { cn } from "@/lib/utils";

const ICON_TONES = {
  purple: "bg-[#F5F3FF] text-[#6D28D9]",
  teal: "bg-[#F0FDFA] text-[#0F766E]",
  blue: "bg-[#EFF6FF] text-[#1D4ED8]",
  amber: "bg-[#FFFBEB] text-[#B45309]",
  rose: "bg-[#FFF1F2] text-[#BE123C]",
  slate: "bg-[#F8FAFC] text-[#475569]",
} as const;

export function KpiCard({
  label,
  value,
  deltaBps,
  comparison,
  icon,
  polarity = "higher-better",
  tone = "purple",
  valueTone = "default",
}: {
  label: string;
  value: string;
  deltaBps?: number | null;
  comparison?: string;
  icon: ReactNode;
  polarity?: "higher-better" | "lower-better";
  tone?: keyof typeof ICON_TONES;
  valueTone?: "default" | "negative";
}) {
  const pending = deltaBps === undefined;
  const unavailable = deltaBps == null;
  const direction = pending || unavailable ? "flat" : deltaBps > 0 ? "up" : deltaBps < 0 ? "down" : "flat";
  const improved =
    pending || unavailable || deltaBps === 0
      ? "flat"
      : (polarity === "higher-better" ? deltaBps > 0 : deltaBps < 0)
        ? "positive"
        : "negative";

  return (
    <article className="dash-panel flex min-h-[118px] flex-col justify-between">
      <div className="flex items-center gap-2.5">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", ICON_TONES[tone])}>{icon}</span>
        <p className="dash-stat-label">{label}</p>
      </div>
      <p className={cn("mt-3 text-xl leading-7 font-semibold tracking-tight tabular-nums", valueTone === "negative" ? "text-rose-700" : "text-[#12141A]")}>
        {value}
      </p>
      {comparison ? (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs leading-5">
          <span
            className={cn(
              "inline-flex items-center gap-1 font-medium tabular-nums",
              improved === "positive" && "text-emerald-700",
              improved === "negative" && "text-rose-700",
              improved === "flat" && "text-[#667085]",
            )}
          >
            {pending || unavailable ? null : direction === "up" ? <TrendingUp className="size-3" /> : null}
            {pending || unavailable ? null : direction === "down" ? <TrendingDown className="size-3" /> : null}
            {pending || unavailable ? null : direction === "flat" ? <Minus className="size-3" /> : null}
            {pending || unavailable ? "—" : formatDelta(deltaBps)}
          </span>
          <span className="text-[#98A2B3]">{unavailable && !pending ? "Comparison unavailable" : comparison}</span>
        </p>
      ) : null}
    </article>
  );
}
