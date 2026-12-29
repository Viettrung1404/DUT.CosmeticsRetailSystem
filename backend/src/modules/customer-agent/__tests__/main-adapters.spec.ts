import { ShoppingCatalog } from "../catalog";
import { verifiedVariantPrice } from "@modules/products/application/services/public-catalog.service";
const item = () => ({
  id: "p",
  ref: "",
  slug: "real-serum",
  name: "Serum thật",
  categoryName: "Serum và tinh chất",
  option1Name: "Phân loại / Dung tích",
  variants: [
    {
      id: "v",
      isActive: true,
      option1Value: "30ml",
      effectivePrice: 290000,
      [verifiedVariantPrice]: true,
    },
  ],
});
test("live category and option names are projected without fixture assumptions", async () => {
  const p = item();
  const catalog = new ShoppingCatalog(
    { list: async () => ({ items: [p] }) } as any,
    {} as any,
    () => true,
  );
  const rows = await catalog.list("serum", 300000);
  expect(rows).toHaveLength(1);
  expect(rows[0].variants).toEqual([{ id: "v", ml: 30, priceVnd: 290000 }]);
});
test("weight or missing verified variant price is never guessed", async () => {
  const p = item();
  p.variants[0].option1Value = "30g";
  delete (p.variants[0] as any)[verifiedVariantPrice];
  const catalog = new ShoppingCatalog(
    { byIds: async () => [p] } as any,
    {} as any,
    () => true,
  );
  expect((await catalog.byIds(["p"]))[0].variants).toEqual([
    { id: "v", ml: undefined, priceVnd: null },
  ]);
});
