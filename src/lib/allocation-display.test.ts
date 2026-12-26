import { describe, expect, it } from "vitest";
import { allocatedProductListLabel, allocatedProductNames, allocationDisplayLabel, visibleAllocations } from "./allocation-display";

const names: Record<string, string> = {
  bayreviews: "BayReviews",
  bayengage: "BayEngage",
  bayrewards: "BayRewards",
  inboxeagle: "InboxEagle",
  cuezoe: "CueZoe",
};
const productName = (id: string) => names[id] ?? id;

describe("allocation display", () => {
  it("keeps a 100% single-product allocation", () => {
    expect(
      allocationDisplayLabel([{ productId: "bayengage", percentBps: 10_000 }], productName),
    ).toBe("BayEngage 100%");
  });

  it("shows both products in a 20/80 split", () => {
    expect(
      allocationDisplayLabel(
        [
          { productId: "bayreviews", percentBps: 2000 },
          { productId: "bayengage", percentBps: 8000 },
        ],
        productName,
      ),
    ).toBe("BayReviews 20%; BayEngage 80%");
  });

  it("hides zero-percent products from a 20/80/0 split", () => {
    expect(
      visibleAllocations([
        { productId: "bayreviews", percentBps: 2000 },
        { productId: "bayengage", percentBps: 8000 },
        { productId: "bayrewards", percentBps: 0 },
      ]).map((slice) => slice.productId),
    ).toEqual(["bayreviews", "bayengage"]);
    expect(
      allocationDisplayLabel(
        [
          { productId: "bayreviews", percentBps: 2000 },
          { productId: "bayengage", percentBps: 8000 },
          { productId: "bayrewards", percentBps: 0 },
        ],
        productName,
      ),
    ).toBe("BayReviews 20%; BayEngage 80%");
  });

  it("hides multiple zero-percent allocations", () => {
    expect(
      allocatedProductListLabel(
        {
          allocations: [
            { productId: "bayreviews", percentBps: 2000 },
            { productId: "bayengage", percentBps: 8000 },
            { productId: "bayrewards", percentBps: 0 },
            { productId: "inboxeagle", percentBps: 0 },
            { productId: "cuezoe", percentBps: 0 },
          ],
        },
        productName,
      ),
    ).toBe("BayReviews 20%, BayEngage 80%");
    expect(
      allocatedProductNames(
        {
          allocations: [
            { productId: "bayreviews", percentBps: 2000 },
            { productId: "bayengage", percentBps: 8000 },
            { productId: "bayrewards", percentBps: 0 },
            { productId: "inboxeagle", percentBps: 0 },
          ],
        },
        productName,
      ),
    ).toBe("BayReviews, BayEngage");
  });

  it("keeps product-only line rows that have no percentage", () => {
    expect(allocationDisplayLabel([{ productId: "inboxeagle" }], productName)).toBe("InboxEagle");
  });
});
