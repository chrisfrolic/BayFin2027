import { formatAxisMoney, formatBps, formatMoney } from "@shared/money";
import { periodLabel } from "@shared/periods";
import { useId, useMemo, useState } from "react";
import { Cell, ComposedChart, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, CartesianGrid, Legend } from "recharts";
import { axisTicks, columnHeight, niceChartMax } from "@/lib/chart-scale";

const CHART_COLORS = ["#6D28D9", "#0F766E", "#B45309", "#1D4ED8", "#BE123C", "#475569", "#7C3AED", "#0369A1"];

const tooltipStyle = { borderRadius: 10, borderColor: "#E6E8EF", fontSize: 12 };
const axisTick = { fill: "#667085", fontSize: 11 };

export function TrendChart({
  points,
  currency,
}: {
  points: { period: string; revenueMinor: number; expenseMinor: number; netMinor: number }[];
  currency: string;
}) {
  const data = points.map((point) => ({
    ...point,
    label: periodLabel(point.period),
  }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <Tooltip
            formatter={(value, name) => [formatMoney(Number(value ?? 0), currency), String(name)]}
            labelStyle={{ color: "#12141A" }}
            contentStyle={tooltipStyle}
          />
          <Legend />
          <Bar dataKey="revenueMinor" name="Revenue" fill="#6D28D9" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="expenseMinor" name="Expenses" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Line dataKey="netMinor" name="Net contribution" stroke="#059669" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RevenueTrendChart({ points, currency }: { points: { period: string; revenueMinor: number }[]; currency: string }) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <Tooltip formatter={(value) => formatMoney(Number(value ?? 0), currency)} contentStyle={tooltipStyle} />
          <Line dataKey="revenueMinor" name="Revenue" stroke="#6D28D9" strokeWidth={2.5} dot={{ r: 3, fill: "#6D28D9" }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

type RevenueExpensePoint = {
  period: string;
  revenueMinor: number;
  expenseMinor: number;
  recorded?: boolean;
};

const REVENUE_PALETTE = { top: "#6EE7B7", frontFrom: "#34D399", frontTo: "#047857", side: "#065F46" };
const EXPENSE_PALETTE = { top: "#FDA4AF", frontFrom: "#FB7185", frontTo: "#BE123C", side: "#9F1239" };

function Column3D({
  x,
  baseline,
  width,
  height,
  depthX,
  depthY,
  palette,
  gradientId,
  active,
  delayMs,
}: {
  x: number;
  baseline: number;
  width: number;
  height: number;
  depthX: number;
  depthY: number;
  palette: typeof REVENUE_PALETTE;
  gradientId: string;
  active: boolean;
  delayMs: number;
}) {
  if (height <= 0) return null;
  const y = baseline - height;
  const lift = active ? 5 : 0;
  return (
    <g
      className="chart-3d-column"
      style={{ animationDelay: `${delayMs}ms`, transform: `translateY(${-lift}px)` }}
    >
      <ellipse cx={x + width / 2 + depthX / 2} cy={baseline + 5} rx={width * 0.62} ry={4.5} fill="rgba(15, 23, 42, 0.12)" />
      <polygon
        points={`${x + width},${y} ${x + width + depthX},${y - depthY} ${x + width + depthX},${baseline - depthY} ${x + width},${baseline}`}
        fill={palette.side}
      />
      <rect x={x} y={y} width={width} height={height} fill={`url(#${gradientId})`} />
      <rect x={x + 1.5} y={y + 2} width={Math.max(2, width * 0.18)} height={Math.max(0, height - 4)} fill="rgba(255,255,255,0.28)" />
      <polygon
        points={`${x},${y} ${x + depthX},${y - depthY} ${x + width + depthX},${y - depthY} ${x + width},${y}`}
        fill={palette.top}
      />
    </g>
  );
}

export function RevenueExpenseTrendChart({
  points,
  currency,
  loading = false,
}: {
  points: RevenueExpensePoint[];
  currency: string;
  loading?: boolean;
}) {
  const chartId = useId().replace(/:/g, "");
  const [hover, setHover] = useState<{ period: string; metric: "Revenue" | "Expenses"; amountMinor: number; recorded: boolean; x: number; y: number } | null>(null);
  const data = useMemo(
    () => points.map((point) => ({ ...point, label: periodLabel(point.period), recorded: point.recorded !== false })),
    [points],
  );
  const maxMinor = niceChartMax(Math.max(0, ...data.flatMap((point) => [point.revenueMinor, point.expenseMinor])));
  const ticks = axisTicks(maxMinor);
  const width = Math.max(560, data.length * 92);
  const height = 292;
  const pad = { top: 28, right: 18, bottom: 46, left: 58 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const baseline = pad.top + plotHeight;
  const slot = data.length === 0 ? plotWidth : plotWidth / data.length;
  const barWidth = Math.min(22, Math.max(12, slot * 0.22));
  const gap = Math.max(6, barWidth * 0.35);
  const depthX = Math.max(7, barWidth * 0.42);
  const depthY = Math.max(5, barWidth * 0.28);

  if (loading) {
    return (
      <div className="chart-3d-shell" aria-live="polite" aria-busy="true">
        <div className="chart-3d-legend">
          <span><i className="chart-3d-swatch chart-3d-swatch-revenue" />Revenue</span>
          <span><i className="chart-3d-swatch chart-3d-swatch-expense" />Expenses</span>
        </div>
        <div className="chart-3d-loading" aria-label="Loading financial data">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="chart-3d-loading-group">
              <span className="chart-3d-loading-bar chart-3d-loading-revenue" style={{ animationDelay: `${index * 90}ms` }} />
              <span className="chart-3d-loading-bar chart-3d-loading-expense" style={{ animationDelay: `${index * 90 + 40}ms` }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="chart-3d-shell">
      <div className="chart-3d-legend">
        <span><i className="chart-3d-swatch chart-3d-swatch-revenue" />Revenue</span>
        <span><i className="chart-3d-swatch chart-3d-swatch-expense" />Expenses</span>
      </div>
      <div className="chart-3d-scroll">
        <svg className="chart-3d-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly revenue and expense columns">
          <defs>
            <linearGradient id={`${chartId}-revenue`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={REVENUE_PALETTE.frontTo} />
              <stop offset="55%" stopColor={REVENUE_PALETTE.frontFrom} />
              <stop offset="100%" stopColor="#A7F3D0" />
            </linearGradient>
            <linearGradient id={`${chartId}-expense`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={EXPENSE_PALETTE.frontTo} />
              <stop offset="55%" stopColor={EXPENSE_PALETTE.frontFrom} />
              <stop offset="100%" stopColor="#FECDD3" />
            </linearGradient>
            <linearGradient id={`${chartId}-bg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="100%" stopColor="#FFFFFF" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width={width} height={height} rx="12" fill={`url(#${chartId}-bg)`} />
          {ticks.map((tick) => {
            const y = baseline - (tick / maxMinor) * plotHeight;
            return (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#E6E8EF" strokeDasharray={tick === 0 ? undefined : "3 5"} />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fill="#667085" fontSize="11">{formatAxisMoney(tick)}</text>
              </g>
            );
          })}
          {data.map((point, index) => {
            const groupX = pad.left + slot * index + slot / 2;
            const revenueX = groupX - gap / 2 - barWidth;
            const expenseX = groupX + gap / 2;
            const revenueHeight = columnHeight(point.revenueMinor, maxMinor, plotHeight);
            const expenseHeight = columnHeight(point.expenseMinor, maxMinor, plotHeight);
            return (
              <g key={point.period}>
                <Column3D
                  x={revenueX}
                  baseline={baseline}
                  width={barWidth}
                  height={revenueHeight}
                  depthX={depthX}
                  depthY={depthY}
                  palette={REVENUE_PALETTE}
                  gradientId={`${chartId}-revenue`}
                  active={hover?.period === point.period && hover.metric === "Revenue"}
                  delayMs={index * 70}
                />
                <Column3D
                  x={expenseX}
                  baseline={baseline}
                  width={barWidth}
                  height={expenseHeight}
                  depthX={depthX}
                  depthY={depthY}
                  palette={EXPENSE_PALETTE}
                  gradientId={`${chartId}-expense`}
                  active={hover?.period === point.period && hover.metric === "Expenses"}
                  delayMs={index * 70 + 35}
                />
                <rect
                  x={revenueX - 4}
                  y={pad.top}
                  width={barWidth + depthX + 8}
                  height={plotHeight + depthY}
                  fill="transparent"
                  className="chart-3d-hit"
                  onMouseEnter={(event) => setHover({ period: point.period, metric: "Revenue", amountMinor: point.revenueMinor, recorded: point.recorded, x: event.clientX, y: event.clientY })}
                  onMouseMove={(event) => setHover({ period: point.period, metric: "Revenue", amountMinor: point.revenueMinor, recorded: point.recorded, x: event.clientX, y: event.clientY })}
                  onMouseLeave={() => setHover(null)}
                >
                  <title>{`${point.label} · Revenue · ${point.recorded ? formatMoney(point.revenueMinor, currency) : "No data"}`}</title>
                </rect>
                <rect
                  x={expenseX - 4}
                  y={pad.top}
                  width={barWidth + depthX + 8}
                  height={plotHeight + depthY}
                  fill="transparent"
                  className="chart-3d-hit"
                  onMouseEnter={(event) => setHover({ period: point.period, metric: "Expenses", amountMinor: point.expenseMinor, recorded: point.recorded, x: event.clientX, y: event.clientY })}
                  onMouseMove={(event) => setHover({ period: point.period, metric: "Expenses", amountMinor: point.expenseMinor, recorded: point.recorded, x: event.clientX, y: event.clientY })}
                  onMouseLeave={() => setHover(null)}
                >
                  <title>{`${point.label} · Expenses · ${point.recorded ? formatMoney(point.expenseMinor, currency) : "No data"}`}</title>
                </rect>
                {!point.recorded || (point.revenueMinor === 0 && point.expenseMinor === 0) ? (
                  <text x={groupX} y={baseline - 8} textAnchor="middle" fill="#98A2B3" fontSize="10">
                    {point.recorded ? "0" : "—"}
                  </text>
                ) : null}
                <text x={groupX + depthX / 2} y={height - 18} textAnchor="middle" fill="#344054" fontSize="11" fontWeight="600">
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {hover ? (
        <div className="chart-3d-tooltip" role="status" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          <strong>{periodLabel(hover.period)}</strong>
          <span>{hover.metric}</span>
          <span>{hover.recorded ? formatMoney(hover.amountMinor, currency) : "No data"}</span>
        </div>
      ) : null}
    </div>
  );
}

export function ExpenseTrendChart({ points, currency }: { points: { period: string; expenseMinor: number }[]; currency: string }) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <Tooltip formatter={(value) => formatMoney(Number(value ?? 0), currency)} contentStyle={tooltipStyle} />
          <Bar dataKey="expenseMinor" name="Expenses" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={24} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function NetTrendChart({ points, currency }: { points: { period: string; netMinor: number }[]; currency: string }) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <Tooltip formatter={(value) => formatMoney(Number(value ?? 0), currency)} contentStyle={tooltipStyle} />
          <Line dataKey="netMinor" name="Net contribution" stroke="#059669" strokeWidth={2.5} dot={{ r: 3, fill: "#059669" }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ProfitabilityTrendChart({
  points,
  currency,
}: {
  points: { period: string; netMinor: number; marginBps: number | null }[];
  currency: string;
}) {
  const data = points.map((point) => ({
    label: periodLabel(point.period),
    netMinor: point.netMinor,
    margin: point.marginBps == null ? null : point.marginBps / 100,
  }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis yAxisId="money" tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <YAxis yAxisId="margin" orientation="right" tickFormatter={(value) => `${value}%`} tick={axisTick} axisLine={false} tickLine={false} width={40} />
          <Tooltip
            formatter={(value, name) => (name === "Contribution margin" ? (value == null ? "—" : `${Number(value).toFixed(1)}%`) : formatMoney(Number(value ?? 0), currency))}
            contentStyle={tooltipStyle}
          />
          <Legend />
          <Bar yAxisId="money" dataKey="netMinor" name="Net contribution" fill="#6D28D9" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Line yAxisId="margin" dataKey="margin" name="Contribution margin" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AmountBars({ points, currency, name = "Amount" }: { points: { period: string; amountMinor: number }[]; currency: string; name?: string }) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={axisTick} axisLine={false} tickLine={false} width={52} />
          <Tooltip formatter={(value) => formatMoney(Number(value ?? 0), currency)} contentStyle={tooltipStyle} />
          <Bar dataKey="amountMinor" name={name} fill="#6D28D9" radius={[4, 4, 0, 0]} maxBarSize={32} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RevenueBars({ points, currency }: { points: { period: string; revenueMinor: number }[]; currency: string }) {
  return <RevenueTrendChart points={points} currency={currency} />;
}

export function MarginChart({ points }: { points: { period: string; marginBps: number | null }[] }) {
  const data = points.map((point) => ({ label: periodLabel(point.period), margin: point.marginBps == null ? null : point.marginBps / 100 }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(value) => `${value}%`} tick={axisTick} axisLine={false} tickLine={false} width={44} />
          <Tooltip formatter={(value) => (value == null ? "—" : `${Number(value).toFixed(2)}%`)} contentStyle={tooltipStyle} />
          <Line dataKey="margin" name="Contribution margin" stroke="#6D28D9" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DonutChart({
  slices,
  currency,
  activeId,
  onSelect,
  centerLabel = "Total",
}: {
  slices: { id: string; label: string; amountMinor: number }[];
  currency: string;
  activeId?: string;
  onSelect?: (id: string) => void;
  centerLabel?: string;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.amountMinor, 0);
  return (
    <div className="donut-layout">
      <div className="donut-layout-inner">
      <div className="donut-plot">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="amountMinor"
              nameKey="label"
              innerRadius={54}
              outerRadius={74}
              paddingAngle={2}
              stroke="none"
              onClick={(item) => {
                const id = (item as { payload?: { id?: string } }).payload?.id;
                if (id && onSelect) onSelect(id);
              }}
            >
              {slices.map((slice, index) => (
                <Cell key={slice.id} fill={CHART_COLORS[index % CHART_COLORS.length]} opacity={!activeId || activeId === slice.id ? 1 : 0.35} className={onSelect ? "cursor-pointer" : undefined} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value, name) => {
                const amount = Number(value ?? 0);
                const share = total === 0 ? null : Math.round((amount * 1000) / total) / 10;
                return [`${formatMoney(amount, currency)}${share == null ? "" : ` · ${share.toFixed(1)}%`}`, String(name)];
              }}
              contentStyle={tooltipStyle}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-xs tracking-wide text-[#667085] uppercase">{centerLabel}</div>
            <div className="text-sm font-semibold tabular-nums">{formatMoney(total, currency)}</div>
          </div>
        </div>
      </div>
      <ul className="min-w-0 space-y-1.5">
        {slices.map((slice, index) => {
          const share = total === 0 ? null : Math.round((slice.amountMinor * 1000) / total) / 10;
          const content = (
            <>
              <span className={`size-2.5 rounded-full chart-dot-${index % CHART_COLORS.length}`} />
              <span className="min-w-0 flex-1 truncate text-sm text-[#344054]">{slice.label}</span>
              <span className="text-sm font-medium tabular-nums text-[#12141A]">{formatMoney(slice.amountMinor, currency)}</span>
              <span className="w-12 text-right text-xs text-[#667085]">{share == null ? "—" : `${share.toFixed(1)}%`}</span>
            </>
          );
          return (
            <li key={slice.id}>
              {onSelect ? (
                <button type="button" onClick={() => onSelect(slice.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[#F8F9FC]">
                  {content}
                </button>
              ) : (
                <div className="flex w-full items-center gap-3 px-2 py-1.5">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
      <span className="sr-only">{formatBps(total === 0 ? null : 10000)}</span>
      </div>
    </div>
  );
}
