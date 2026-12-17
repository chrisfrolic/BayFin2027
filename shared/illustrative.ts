/** Illustrative December 2026 figures. Not live accounting data. */
export const ILLUSTRATIVE_PERIOD = "2026-12";

export const ILLUSTRATIVE_PRODUCTS = [
  {
    productId: "bayengage",
    name: "BayEngage",
    code: "BAYENG",
    description: "Email, SMS, and lifecycle marketing for commerce brands.",
    revenueMinor: 5_000_000,
    employeeMinor: 1_280_000,
    infraMinor: 400_000,
    operationsMinor: 120_000,
    marketingMinor: 100_000,
    toolsMinor: 70_000,
    otherMinor: 30_000,
  },
  {
    productId: "bayreviews",
    name: "BayReviews",
    code: "BAYREV",
    description: "Product reviews and user-generated content.",
    revenueMinor: 2_450_000,
    employeeMinor: 640_000,
    infraMinor: 200_000,
    operationsMinor: 60_000,
    marketingMinor: 50_000,
    toolsMinor: 30_000,
    otherMinor: 20_000,
  },
  {
    productId: "bayrewards",
    name: "BayRewards",
    code: "BAYRWD",
    description: "Loyalty and rewards programs.",
    revenueMinor: 1_500_000,
    employeeMinor: 384_000,
    infraMinor: 150_000,
    operationsMinor: 40_000,
    marketingMinor: 30_000,
    toolsMinor: 24_800,
    otherMinor: 10_000,
  },
  {
    productId: "inboxeagle",
    name: "InboxEagle",
    code: "INEAGL",
    description: "Inbox placement and deliverability monitoring.",
    revenueMinor: 2_000_000,
    employeeMinor: 512_000,
    infraMinor: 150_000,
    operationsMinor: 150_000,
    marketingMinor: 180_000,
    toolsMinor: 118_000,
    otherMinor: 90_000,
  },
  {
    productId: "cuezoe",
    name: "CueZoe",
    code: "CUEZOE",
    description: "Onsite personalization and guided shopping.",
    revenueMinor: 1_500_000,
    employeeMinor: 384_000,
    infraMinor: 100_000,
    operationsMinor: 80_000,
    marketingMinor: 60_000,
    toolsMinor: 45_200,
    otherMinor: 30_000,
  },
] as const;

export const ILLUSTRATIVE_INFRA = [
  { id: "aws", category: "aws", amountMinor: 620_000 },
  { id: "firebase", category: "firebase", amountMinor: 180_000 },
  { id: "hosting", category: "hosting", amountMinor: 90_000 },
  { id: "monitoring", category: "monitoring", amountMinor: 50_000 },
  { id: "email", category: "email", amountMinor: 40_000 },
  { id: "other", category: "other", amountMinor: 20_000 },
] as const;

export const INFRA_SPLIT_BPS = [
  { productId: "bayengage", percentBps: 4_000 },
  { productId: "bayreviews", percentBps: 2_000 },
  { productId: "bayrewards", percentBps: 1_500 },
  { productId: "inboxeagle", percentBps: 1_500 },
  { productId: "cuezoe", percentBps: 1_000 },
] as const;

export function productExpenseMinor(product: (typeof ILLUSTRATIVE_PRODUCTS)[number]): number {
  return (
    product.employeeMinor +
    product.infraMinor +
    product.operationsMinor +
    product.marketingMinor +
    product.toolsMinor +
    product.otherMinor
  );
}
