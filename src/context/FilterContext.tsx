import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { currentPeriod } from "@shared/periods";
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

function stored(key: string, fallback: string) {
  return localStorage.getItem(key) || fallback;
}

export function FilterProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState(() => stored("bayiq-currency", "USD"));
  const [period, setPeriodState] = useState(() => stored("bayiq-period", currentPeriod()));
  const [productId, setProductState] = useState(() => stored("bayiq-product", "all"));
  const [headerAction, setHeaderAction] = useState<HeaderAction | null>(null);

  useEffect(() => localStorage.setItem("bayiq-currency", currency), [currency]);
  useEffect(() => localStorage.setItem("bayiq-period", period), [period]);
  useEffect(() => localStorage.setItem("bayiq-product", productId), [productId]);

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
