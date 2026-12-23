export function compareProductCodes(a: string, b: string): number {
  return a.trim().localeCompare(b.trim(), undefined, { numeric: true, sensitivity: "base" });
}

export function sortProductsByCode<T extends { code: string }>(products: T[]): T[] {
  return [...products].sort((left, right) => compareProductCodes(left.code, right.code));
}
