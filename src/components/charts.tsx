import { formatAxisMoney, formatBps, formatMoney } from "@shared/money";
import { periodLabel } from "@shared/periods";
import { Cell, ComposedChart, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, CartesianGrid, Legend } from "recharts";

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

export function RevenueExpenseTrendChart({
  points,
  currency,
}: {
  points: { period: string; revenueMinor: number; expenseMinor: number }[];
  currency: string;
}) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64 min-w-0">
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
          <Bar dataKey="expenseMinor" name="Expenses" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={24} />
          <Line dataKey="revenueMinor" name="Revenue" stroke="#6D28D9" strokeWidth={2.5} dot={{ r: 3, fill: "#6D28D9" }} />
        </ComposedChart>
      </ResponsiveContainer>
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
            <Tooltip formatter={(value, name) => [formatMoney(Number(value ?? 0), currency), String(name)]} contentStyle={tooltipStyle} />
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
              <span className="size-2.5 rounded-full" style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} />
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
