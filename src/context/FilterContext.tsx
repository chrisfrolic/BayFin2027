import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { latestReportingPeriod, resolveReportingPeriod } from "@shared/periods";
import type { HeaderAction } from "@/components/shell-types";

interface Filters {
  currency: string;
  period: string;
  productId: string;
  setCurrency: (currency: string) => void;
  setPeriod: (period: string) => void;
  setProductId: (productId: string) => void;
  headerAction: HeaderAction | null;
  setHeaderAction: (action: HeaderAction | null) => void;
}

const FilterContext = createContext<Filters | null>(null);

const SEEN_LATEST_KEY = "bayiq-seen-latest-period";

function stored(key: string, fallback: string) {
  return localStorage.getItem(key) || fallback;
}

function initialPeriod(): string {
  const resolved = resolveReportingPeriod(localStorage.getItem("bayiq-period"), localStorage.getItem(SEEN_LATEST_KEY));
  localStorage.setItem(SEEN_LATEST_KEY, resolved.seenLatest);
  return resolved.period;
}

export function FilterProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState(() => stored("bayiq-currency", "USD"));
  const [period, setPeriodState] = useState(initialPeriod);
  const [productId, setProductState] = useState(() => stored("bayiq-product", "all"));
  const [headerAction, setHeaderAction] = useState<HeaderAction | null>(null);

  useEffect(() => localStorage.setItem("bayiq-currency", currency), [currency]);
  useEffect(() => localStorage.setItem("bayiq-period", period), [period]);
  useEffect(() => localStorage.setItem("bayiq-product", productId), [productId]);
  useEffect(() => {
    const tick = () => {
      const latest = latestReportingPeriod();
      const seen = localStorage.getItem(SEEN_LATEST_KEY);
      if (seen && seen >= latest) return;
      localStorage.setItem(SEEN_LATEST_KEY, latest);
      setPeriodState(latest);
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const value = useMemo<Filters>(
    () => ({
      currency,
      period,
      productId,
      setCurrency: setCurrencyState,
      setPeriod: setPeriodState,
      setProductId: setProductState,
      headerAction,
      setHeaderAction,
    }),
    [currency, period, productId, headerAction],
  );
  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useFilters(): Filters {
  const value = useContext(FilterContext);
  if (!value) throw new Error("FilterProvider is missing.");
  return value;
}

export function useHeaderAction(action: HeaderAction | null) {
  const { setHeaderAction } = useFilters();
  const latest = useRef(action);
  latest.current = action;
  const label = action?.label ?? "";
  useEffect(() => {
    const current = latest.current;
    if (!current) {
      setHeaderAction(null);
      return;
    }
    setHeaderAction({ label: current.label, onClick: () => latest.current?.onClick() });
    return () => setHeaderAction(null);
  }, [label, setHeaderAction]);
}
