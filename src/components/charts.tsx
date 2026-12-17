import { formatAxisMoney, formatBps, formatMoney } from "@shared/money";
import { periodLabel } from "@shared/periods";
import { Cell, ComposedChart, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, CartesianGrid, Legend } from "recharts";

const COLORS = ["#6D28D9", "#0F766E", "#B45309", "#1D4ED8", "#BE123C", "#475569", "#7C3AED", "#0369A1"];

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
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} width={56} />
          <Tooltip
            formatter={(value, name) => [formatMoney(Number(value ?? 0), currency), String(name)]}
            labelStyle={{ color: "#12141A" }}
            contentStyle={{ borderRadius: 12, borderColor: "#E6E8EF" }}
          />
          <Legend />
          <Bar dataKey="revenueMinor" name="Revenue" fill="#6D28D9" radius={[6, 6, 0, 0]} maxBarSize={28} />
          <Bar dataKey="expenseMinor" name="Expenses" fill="#CBD5E1" radius={[6, 6, 0, 0]} maxBarSize={28} />
          <Line dataKey="netMinor" name="Net contribution" stroke="#059669" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RevenueBars({ points, currency }: { points: { period: string; revenueMinor: number }[]; currency: string }) {
  const data = points.map((point) => ({ ...point, label: periodLabel(point.period) }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatAxisMoney} tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} width={56} />
          <Tooltip formatter={(value) => formatMoney(Number(value ?? 0), currency)} contentStyle={{ borderRadius: 12, borderColor: "#E6E8EF" }} />
          <Bar dataKey="revenueMinor" name="Revenue" fill="#6D28D9" radius={[6, 6, 0, 0]} maxBarSize={32} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MarginChart({ points }: { points: { period: string; marginBps: number | null }[] }) {
  const data = points.map((point) => ({ label: periodLabel(point.period), margin: point.marginBps == null ? null : point.marginBps / 100 }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F4" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(value) => `${value}%`} tick={{ fill: "#667085", fontSize: 12 }} axisLine={false} tickLine={false} width={48} />
          <Tooltip formatter={(value) => (value == null ? "—" : `${Number(value).toFixed(2)}%`)} contentStyle={{ borderRadius: 12, borderColor: "#E6E8EF" }} />
          <Line dataKey="margin" name="Contribution margin" stroke="#6D28D9" strokeWidth={2} dot={{ r: 3 }} connectNulls />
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
}: {
  slices: { id: string; label: string; amountMinor: number }[];
  currency: string;
  activeId?: string;
  onSelect: (id: string) => void;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.amountMinor, 0);
  return (
    <div className="grid gap-4 lg:grid-cols-[220px_1fr] lg:items-center">
      <div className="relative h-56">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="amountMinor" nameKey="label" innerRadius={62} outerRadius={84} paddingAngle={2} stroke="none" onClick={(item) => { const id = (item as { payload?: { id?: string } }).payload?.id; if (id) onSelect(id); }}>
              {slices.map((slice, index) => (
                <Cell key={slice.id} fill={COLORS[index % COLORS.length]} opacity={!activeId || activeId === slice.id ? 1 : 0.35} className="cursor-pointer" />
              ))}
            </Pie>
            <Tooltip formatter={(value, name) => [formatMoney(Number(value ?? 0), currency), String(name)]} contentStyle={{ borderRadius: 12, borderColor: "#E6E8EF" }} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-[11px] tracking-wide text-[#667085] uppercase">Total</div>
            <div className="text-sm font-semibold tabular-nums">{formatMoney(total, currency)}</div>
          </div>
        </div>
      </div>
      <ul className="space-y-2">
        {slices.map((slice, index) => {
          const share = total === 0 ? null : Math.round((slice.amountMinor * 1000) / total) / 10;
          return (
            <li key={slice.id}>
              <button type="button" onClick={() => onSelect(slice.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[#F8F9FC]">
                <span className="size-2.5 rounded-full" style={{ background: COLORS[index % COLORS.length] }} />
                <span className="flex-1 text-sm text-[#344054]">{slice.label}</span>
                <span className="text-sm font-medium tabular-nums text-[#12141A]">{formatMoney(slice.amountMinor, currency)}</span>
                <span className="w-12 text-right text-xs text-[#667085]">{share == null ? "—" : `${share.toFixed(1)}%`}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <span className="sr-only">{formatBps(total === 0 ? null : 10000)}</span>
    </div>
  );
}
