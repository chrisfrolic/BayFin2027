import { useId, useRef, useState, type ReactNode } from "react";
import { Info, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { formatDelta } from "@shared/money";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { KpiTooltipCopy } from "@/lib/kpi-tooltips";
import { cn } from "@/lib/utils";

const ICON_TONES = {
  purple: "bg-[#F5F3FF] text-[#6D28D9]",
  teal: "bg-[#F0FDFA] text-[#0F766E]",
  blue: "bg-[#EFF6FF] text-[#1D4ED8]",
  amber: "bg-[#FFFBEB] text-[#B45309]",
  rose: "bg-[#FFF1F2] text-[#BE123C]",
  slate: "bg-[#F8FAFC] text-[#475569]",
} as const;

export function KpiInfo({ label, tooltip }: { label: string; tooltip: KpiTooltipCopy }) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const openBeforePointer = useRef(false);

  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={120}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="kpi-info"
          aria-label={`About ${label}`}
          aria-expanded={open}
          aria-controls={open ? tooltipId : undefined}
          onPointerDown={() => {
            openBeforePointer.current = open;
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onClick={(event) => {
            event.preventDefault();
            setOpen(!openBeforePointer.current);
          }}
        >
          <Info className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent id={tooltipId} side="bottom" align="start">
        <p>{tooltip}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export function CostKpiGrid({ children }: { children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {children}
    </section>
  );
}

export function CostKpiCard({
  label,
  value,
  hint,
  tooltip,
}: {
  label: string;
  value: string;
  hint: string;
  tooltip: KpiTooltipCopy;
}) {
  return (
    <article className="flex h-full min-h-[5.75rem] flex-col rounded-2xl border border-[#E6E8EF] bg-white px-4 py-3">
      <div className="flex items-start gap-1">
        <p className="text-xs font-medium text-[#667085]">{label}</p>
        <KpiInfo label={label} tooltip={tooltip} />
      </div>
      <p className="mt-1 text-xl font-semibold tabular-nums text-[#12141A]">{value}</p>
      <p className="mt-1 text-xs text-[#98A2B3]">{hint}</p>
    </article>
  );
}

export function KpiCard({
  label,
  value,
  deltaBps,
  comparison,
  icon,
  polarity = "higher-better",
  tone = "purple",
  valueTone = "default",
  tooltip,
}: {
  label: string;
  value: string;
  deltaBps?: number | null;
  comparison?: string;
  icon: ReactNode;
  polarity?: "higher-better" | "lower-better";
  tone?: keyof typeof ICON_TONES;
  valueTone?: "default" | "negative";
  tooltip?: KpiTooltipCopy;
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
        <div className="flex min-w-0 items-start gap-1">
          <p className="dash-stat-label">{label}</p>
          {tooltip ? <KpiInfo label={label} tooltip={tooltip} /> : null}
        </div>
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
