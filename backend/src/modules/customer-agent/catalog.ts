import {
  PublicCatalogService,
  verifiedVariantPrice,
} from "@modules/products/application/services/public-catalog.service";
import { ProductFilterDto } from "@modules/products/presentation/dtos/product-filter.dto";
import type { ProductResponseDto } from "@modules/products/presentation/dtos/product-response.dto";
import type { PrismaClient } from "@prisma/client";
import type { Item } from "./conversations";
import type { Catalog } from "./shopping";
import { folded } from "./routing";

function project(p: ProductResponseDto): Item {
  const names = [p.option1Name, p.option2Name, p.option3Name];
  const volumeFields = names
    .map((n, i) =>
      /(?:^|[\s/])dung tich(?:$|[\s/])/.test(folded(n ?? "")) ? i : -1,
    )
    .filter((i) => i >= 0);
  const index = volumeFields.length === 1 ? volumeFields[0] : -1;
  return {
    id: p.id,
    ref: "",
    name: p.name,
    slug: p.slug,
    ingredients: p.ingredients?.map((i) => i.ingredientName),
    variants: p.variants
      .filter((v) => v.isActive && v.id)
      .map((v) => {
        const value = [v.option1Value, v.option2Value, v.option3Value][index];
        const match = value?.trim().match(/^(\d{1,4})\s*ml$/i);
        const verified =
          verifiedVariantPrice in v && v[verifiedVariantPrice] === true;
        return {
          id: v.id!,
          ml: match ? Number(match[1]) : undefined,
          priceVnd: verified ? (v.effectivePrice ?? null) : null,
        };
      }),
  };
}
export class ShoppingCatalog implements Catalog {
  constructor(
    private service: PublicCatalogService,
    private db: PrismaClient,
    private published: () => boolean,
  ) {}
  async list(query: string, maxPrice: number) {
    const filter = Object.assign(new ProductFilterDto(), {
      maxPrice,
      page: 1,
      limit: 20,
    });
    const categoryMatches = (name: string) =>
      query === "serum"
        ? /\bserum\b|\btinh chat\b/.test(folded(name))
        : folded(name) === folded(query);
    const categories = this.db.category?.findMany
      ? await this.db.category.findMany({
          where: { isActive: true },
          select: { id: true, name: true },
        })
      : [];
    const categoryIds = categories
      .filter((c) => categoryMatches(c.name))
      .map((c) => c.id);
    if (categoryIds.length) filter.categoryIds = categoryIds;
    const { items } = await this.service.list(
      filter,
      undefined,
      categoryIds.length ? undefined : query,
      { preview: true },
    );
    return items
      .filter((i) => categoryMatches(i.categoryName ?? ""))
      .map(project);
  }
  async byIds(ids: string[]) {
    return (await this.service.byIds(ids)).map(project);
  }
  async stock(productId: string, variantId: string, city: string) {
    if (!this.published()) return { complete: false, rows: [] };
    // Left join preserves a missing inventory row. One additional store detects truncation.
    const stores = await this.db.$queryRaw<
      {
        storeId: string;
        hasInventory: boolean;
        availableQuantity: number | null;
      }[]
    >`SELECT s.id AS "storeId", i.id IS NOT NULL AS "hasInventory", i.available_quantity AS "availableQuantity"
 FROM stores s
 JOIN product_variants v ON v.id=${variantId}::uuid AND v.product_id=${productId}::uuid AND v.is_active
 JOIN products p ON p.id=v.product_id AND p.is_active
 JOIN categories c ON p.category_id=c.id AND c.is_active
 LEFT JOIN brands b ON b.id=p.brand_id
 LEFT JOIN inventory i ON i.store_id=s.id AND i.product_variant_id=v.id
 WHERE (p.brand_id IS NULL OR b.is_active) AND s.is_active AND s.type='STORE' AND s.city=${city}
 ORDER BY s.id LIMIT 201`;
    return { complete: stores.length <= 200, rows: stores.slice(0, 200) };
  }
}
