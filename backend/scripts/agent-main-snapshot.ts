import type { INestApplication } from "@nestjs/common";
import {
  PublicCatalogService,
  verifiedVariantPrice,
} from "../src/modules/products/application/services/public-catalog.service";
import { ProductFilterDto } from "../src/modules/products/presentation/dtos/product-filter.dto";
import { ContentService } from "../src/modules/customer-experience/application/content.service";
import { PrismaService } from "../src/infrastructure/database/prisma.service";
import {
  policySlugs,
  documents,
} from "../src/modules/customer-agent/policy-source";
import { folded } from "../src/modules/customer-agent/routing";
export async function liveSnapshot(app: INestApplication) {
  const db = app.get(PrismaService),
    catalog = app.get(PublicCatalogService),
    content = app.get(ContentService);
  const categories = await db.category.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
  });
  const ids = categories
    .filter((c) => /\bserum\b|\btinh chat\b/.test(folded(c.name)))
    .map((c) => c.id);
  const result = await catalog.list(
    Object.assign(new ProductFilterDto(), {
      categoryIds: ids,
      page: 1,
      limit: 100,
    }),
    undefined,
    undefined,
    { preview: true },
  );
  const products = result.items.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.categoryName,
    flashSaleEndDate: "flashSaleEndDate" in p ? p.flashSaleEndDate : null,
    promotionSlots: p.promotions
      ?.filter((o) => "isFlashSale" in o && o.isFlashSale)
      .map((o) => "slotStartHour" in o ? o.slotStartHour : null),
    optionNames: [p.option1Name, p.option2Name, p.option3Name],
    ingredients: p.ingredients?.map((i) => i.ingredientName) ?? [],
    variants: p.variants
      .filter((v) => v.isActive)
      .map((v) => ({
        id: v.id,
        values: [v.option1Value, v.option2Value, v.option3Value],
        priceVnd: v.effectivePrice,
        verified: v[verifiedVariantPrice] === true,
      })),
  }));
  const variantIds = products.flatMap((p) => p.variants.map((v) => v.id!));
  const stock = variantIds.length
    ? await db.$queryRaw<
        any[]
      >`SELECT s.id AS "storeId",s.city,v.id AS "variantId",i.id IS NOT NULL AS "hasInventory",i.available_quantity AS "availableQuantity" FROM stores s CROSS JOIN product_variants v LEFT JOIN inventory i ON i.store_id=s.id AND i.product_variant_id=v.id WHERE s.is_active AND s.type='STORE' AND v.id=ANY(${variantIds}::uuid[]) ORDER BY s.city,s.id,v.id`
    : [];
  const policies = documents(await content.policySnapshot(policySlugs));
  return {
    at: new Date().toISOString(),
    readOnly: true,
    categories: categories.filter((c) => ids.includes(c.id)),
    total: result.total,
    products,
    stock,
    policies,
  };
}
