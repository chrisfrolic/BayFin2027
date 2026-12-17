export class FinanceInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinanceInputError";
  }
}

export function assertIntegerMinor(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new FinanceInputError(`${label} must be an integer number of minor units.`);
  }
}

/** Ratio in basis points of a percent. 5552 = 55.52%. Null when the denominator is zero. */
export function ratioBps(part: number, whole: number): number | null {
  assertIntegerMinor(part, "Amount");
  assertIntegerMinor(whole, "Amount");
  if (whole === 0) return null;
  const negative = (part < 0) !== (whole < 0);
  const numerator = Math.abs(part) * 10_000;
  const denominator = Math.abs(whole);
  const quotient = Math.floor(numerator / denominator);
  const remainder = numerator % denominator;
  const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
  return negative ? -rounded : rounded;
}

export function percentChangeBps(current: number, previous: number): number | null {
  assertIntegerMinor(current, "Amount");
  assertIntegerMinor(previous, "Amount");
  if (previous === 0) return null;
  return ratioBps(current - previous, Math.abs(previous));
}

export function formatBps(bps: number | null, fractionDigits = 1): string {
  if (bps === null || Number.isNaN(bps)) return "—";
  const sign = bps < 0 ? "-" : "";
  const absolute = Math.abs(bps);
  const factor = 10 ** (2 - fractionDigits);
  const rounded = Math.floor((absolute + factor / 2) / factor);
  const scale = 10 ** fractionDigits;
  const whole = Math.floor(rounded / scale);
  const fraction = rounded % scale;
  if (fractionDigits <= 0) return `${sign}${whole}%`;
  return `${sign}${whole}.${String(fraction).padStart(fractionDigits, "0")}%`;
}

export function formatDelta(bps: number | null): string {
  if (bps === null) return "—";
  if (bps === 0) return formatBps(0);
  return bps > 0 ? `+${formatBps(bps)}` : formatBps(bps);
}

export function formatMoney(minor: number, currency: string): string {
  assertIntegerMinor(minor, "Amount");
  const sign = minor < 0 ? -1 : 1;
  const absolute = Math.abs(minor);
  const dollars = Math.floor(absolute / 100);
  const cents = absolute % 100;
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(sign * (dollars + cents / 100));
  return formatted;
}

export function formatAxisMoney(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const dollars = Math.abs(minor) / 100;
  if (dollars >= 1_000_000) return `${sign}$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 10_000) return `${sign}$${Math.round(dollars / 1000)}k`;
  if (dollars >= 1000) return `${sign}$${(dollars / 1000).toFixed(1)}k`;
  return `${sign}$${Math.round(dollars)}`;
}

export function parseMoneyToMinor(input: string): number {
  const cleaned = input.trim().replace(/,/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new FinanceInputError("Enter an amount with up to 2 decimal places.");
  }
  const negative = cleaned.startsWith("-");
  const [whole, fraction = ""] = cleaned.replace("-", "").split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor)) throw new FinanceInputError("Amount is too large.");
  return negative ? -minor : minor;
}

export function minorToInput(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}
