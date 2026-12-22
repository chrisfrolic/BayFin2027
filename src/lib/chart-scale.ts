/** Round a positive maximum up to a readable axis ceiling. Zero stays at 1 so empty months still plot. */
export function niceChartMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const magnitude = 10 ** exponent;
  const normalized = value / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

/** Front-face height in pixels. Zero and negative amounts draw no column. */
export function columnHeight(amountMinor: number, maxMinor: number, plotHeight: number): number {
  if (amountMinor <= 0 || maxMinor <= 0 || plotHeight <= 0) return 0;
  return Math.max(2, (amountMinor / maxMinor) * plotHeight);
}

export function axisTicks(maxMinor: number, count = 4): number[] {
  return Array.from({ length: count + 1 }, (_, index) => Math.round((maxMinor * index) / count));
}
