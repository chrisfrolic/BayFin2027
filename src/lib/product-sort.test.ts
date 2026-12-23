import { describe, expect, it } from "vitest";
import { sortProductsByCode } from "./product-sort";

describe("product code sorting", () => {
  it("orders product codes in ascending alphanumeric order", () => {
    const products = [
      { code: "TGB-06", name: "B2B" },
      { code: "TGB-02", name: "BayEngage" },
      { code: "TGB-03", name: "BayRewards" },
      { code: "TGB-05", name: "CueZoe" },
      { code: "TGB-01", name: "BayReviews" },
      { code: "TGB-04", name: "InboxEagle" },
    ];

    expect(sortProductsByCode(products).map((product) => product.code)).toEqual([
      "TGB-01",
      "TGB-02",
      "TGB-03",
      "TGB-04",
      "TGB-05",
      "TGB-06",
    ]);
    expect(sortProductsByCode(products).map((product) => product.name)).toEqual([
      "BayReviews",
      "BayEngage",
      "BayRewards",
      "InboxEagle",
      "CueZoe",
      "B2B",
    ]);
  });

  it("keeps archived products in the same code order", () => {
    const products = [
      { code: "TGB-04", archived: true },
      { code: "TGB-01", archived: false },
      { code: "TGB-06", archived: false },
      { code: "tgb-02", archived: true },
    ];

    expect(sortProductsByCode(products).map((product) => product.code)).toEqual([
      "TGB-01",
      "tgb-02",
      "TGB-04",
      "TGB-06",
    ]);
  });
});
