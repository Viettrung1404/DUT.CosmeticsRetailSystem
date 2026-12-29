import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import { ApiError } from "@/shared/api/errors";
import { getServerEnv } from "@/shared/config/env";
import { readApiResponse } from "@/shared/api/response";
import { fetchWithTimeout } from "@/shared/api/transport";
import { productSchema, productPageSchema } from "./contracts";
import { searchHintsSchema } from "./search-hints";
export type { Product, ProductPage } from "./contracts";

const money = z.union([z.number(), z.string()]).transform(Number);
export const categorySchema: z.ZodType<Category> = z.lazy(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    imageUrl: z.string().nullable().optional(),
    children: z.array(categorySchema),
  }),
);
export interface Category {
  id: string;
  name: string;
  slug: string;
  imageUrl?: string | null;
  children: Category[];
}
const bannerSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    imageUrl: z.string(),
    linkUrl: z.string().nullable().optional(),
    position: z.string(),
  }),
);
const postSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      slug: z.string(),
      excerpt: z.string().nullable().optional(),
      featuredImage: z.string().nullable().optional(),
      publishedAt: z.string().nullable().optional(),
      category: z.object({ name: z.string() }).nullable().optional(),
    }),
  ),
  total: z.number(),
});
const blogPostSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  content: z.string(),
  excerpt: z.string().nullable().optional(),
  featuredImage: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  metaTitle: z.string().nullable().optional(),
  metaDescription: z.string().nullable().optional(),
  category: z.object({ name: z.string(), slug: z.string() }).nullable().optional(),
  author: z.object({ fullName: z.string() }).nullable().optional(),
  viewsCount: z.number().nullable().optional(),
});
const brandSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    logoUrl: z.string().nullable().optional(),
  }),
);
const brandDetailSchema = brandSchema.element.extend({
  bannerUrl: z.string().nullable(),
  description: z.string().nullable(),
  countryOfOrigin: z.string().nullable(),
  metaTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
});
const storeSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  address: z.string(),
  city: z.string(),
  district: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  openingHours: z.unknown().nullable(),
});
const promotionSchema = z.object({
  slotStartHour: z.number().nullable().optional(),
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  type: z.string(),
  value: money,
  minOrderAmount: money,
  maxDiscountAmount: money.nullable(),
  startDate: z.string(),
  endDate: z.string(),
  isFlashSale: z.boolean(),
});
const promotionPageSchema = z.object({
  items: z.array(promotionSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  serverTime: z.string(),
});
export type PromotionPage = z.infer<typeof promotionPageSchema>;
const promotionDetailSchema = promotionSchema.extend({
  serverTime: z.string(),
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  products: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      name: z.string(),
      slug: z.string(),
      imageUrl: z.string().nullable(),
      price: money,
      originalPrice: money.optional(),
      remaining: z.number(),
    }),
  ),
});
const blogCategoriesSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    description: z.string().nullable(),
  }),
);
const faqSchema = z.array(
  z.object({
    category: z.string(),
    items: z.array(z.object({ id: z.string(), question: z.string(), answer: z.string() })),
  }),
);
const pageSchema = z.object({
  title: z.string(),
  slug: z.string(),
  content: z.string(),
  metaTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
});
const reviewsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      rating: z.number(),
      title: z.string().nullable().optional(),
      content: z.string().nullable().optional(),
      reviewerName: z.string().nullable().optional(),
      createdAt: z.string(),
    }),
  ),
  total: z.number(),
  avgRating: z.number(),
  histogram: z.record(z.string(), z.number()),
});
const facetsSchema = z.object({
  categories: z.array(
    z.object({ id: z.string(), name: z.string(), slug: z.string(), count: z.number() }),
  ),
  brands: z.array(
    z.object({ id: z.string(), name: z.string(), slug: z.string(), count: z.number() }),
  ),
  tags: z.array(z.object({ name: z.string(), count: z.number() })),
});
const availabilitySchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    address: z.string(),
    city: z.string(),
    available: z.number(),
  }),
);
const flashCardsSchema = z.array(
  z.object({
    promotionId: z.string(),
    promotionName: z.string(),
    campaignStartDate: z.string().optional(),
    campaignEndDate: z.string().optional(),
    isFeatured: z.boolean().optional(),
    serverTime: z.string(),
    endDate: z.string(),
    conditional: z.boolean(),
    remaining: z.number(),
    variantId: z.string(),
    stockQuantity: z.number(),
    variantLabel: z.string().optional(),
    productId: z.string(),
    name: z.string(),
    slug: z.string(),
    brandName: z.string().nullable(),
    imageUrl: z.string().nullable(),
    originalPrice: money,
    effectivePrice: money,
  }),
);
export const suggestionsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    imageUrl: z.string().nullable().optional(),
    price: money,
  }),
);
export type FlashCard = z.infer<typeof flashCardsSchema>[number];

async function load(path: string, origin: string, timeout: number, policy: string) {
  const init: RequestInit = JSON.parse(policy);
  const response = await fetchWithTimeout(
    `${origin}${path}`,
    {
      headers: { Accept: "application/json" },
      cache: "no-store",
      ...init,
    },
    timeout,
  );
  return (await readApiResponse(response, z.unknown())).data;
}

// Only these anonymous reference DTOs may survive a render. Never add commerce or user data.
const referenceSchema = (path: string) =>
  path === "/categories/tree"
    ? z.array(categorySchema)
    : /^\/brands\?limit=\d+$/.test(path)
      ? brandSchema
      : undefined;
const loadReference = unstable_cache(
  async (path: string, origin: string, timeout: number) => {
    const schema = referenceSchema(path);
    if (!schema) throw new Error("Invalid public reference cache path");
    const data = await load(path, origin, timeout, "{}");
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new ApiError(502, "INVALID_RESPONSE");
    return parsed.data;
  },
  ["catalog-reference-v1"],
  { revalidate: 60, tags: ["catalog-reference"] },
);

// Primitive keys dedup metadata, layout and pages even with custom timeout signals.
// React scopes this memo to the current render; price/stock/offers stay fresh across requests.
const loadForRender = cache(
  async (path: string, origin: string, timeout: number, policy: string) =>
    referenceSchema(path)
      ? loadReference(path, origin, timeout)
      : load(path, origin, timeout, policy),
);

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const env = getServerEnv();
  const data = await loadForRender(
    path,
    env.BACKEND_API_BASE_URL.replace(/\/$/, ""),
    env.BACKEND_TIMEOUT_MS,
    JSON.stringify(init ?? {}),
  );
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(502, "INVALID_RESPONSE");
  return parsed.data;
}
export interface ProductFilters {
  q?: string;
  categoryId?: string;
  brandId?: string;
  categoryIds?: string[];
  brandIds?: string[];
  tags?: string[];
  minPrice?: number;
  maxPrice?: number;
  rating?: number;
  tag?: string;
  sortBy?: string;
  page?: number;
  limit?: number;
}
async function searchHeaders() {
  const { headers, cookies } = await import("next/headers");
  const result: Record<string,string> = { Accept: "application/json" };
  const guest = (await headers()).get("x-search-session");
  if (guest && /^[a-f0-9-]{36}$/i.test(guest)) result["x-session-id"] = guest;
  const { authRuntime, cookieName } = await import("@/shared/auth/server");
  const id = (await cookies()).get(cookieName())?.value;
  if (id && /^[a-f0-9]{64}$/.test(id)) {
    const session = await authRuntime().store.get<import("@/shared/auth/broker").Session>(id).catch(() => null);
    if (session && session.expiresAt > Date.now()) result.Authorization = `Bearer ${session.accessToken}`;
  }
  return result;
}
export async function getProducts(filters: ProductFilters = {}) {
  const { q, ...rest } = filters;
  const params = new URLSearchParams();
  Object.entries(rest).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  if (q) params.set("q", q);
  params.sort();
  const path = `/customer/products${q ? "/search" : ""}?${params}`;
  if (q && process.env.NEXT_PUBLIC_INTELLIGENT_SEARCH === "true") {
    const env = getServerEnv();
    const response = await fetchWithTimeout(
      env.BACKEND_API_BASE_URL.replace(/\/$/, "") + path,
      { headers: await searchHeaders(), cache: "no-store" },
      env.BACKEND_TIMEOUT_MS,
    );
    return (await readApiResponse(response, productPageSchema)).data;
  }
  return request(path, productPageSchema);
}
export const getProduct = (slug: string) =>
  request(`/customer/products/${encodeURIComponent(slug)}`, productSchema, {
    cache: "no-store",
  });
export const getRelated = (id: string) =>
  request(`/customer/products/${encodeURIComponent(id)}/related?limit=4`, z.array(productSchema), {
    cache: "no-store",
  });
export const getCategories = () => request("/categories/tree", z.array(categorySchema));
export const getBanners = (position: string) =>
  request(`/banners?position=${encodeURIComponent(position)}`, bannerSchema);
export const getPosts = () => request("/blog/posts?page=1&limit=3", postSchema);
export const getBlogPosts = (page = 1) => request(`/blog/posts?page=${page}&limit=12`, postSchema);
export const getBlogPost = (slug: string) =>
  request(`/blog/posts/${encodeURIComponent(slug)}`, blogPostSchema);
export const getBrands = (limit = 8) =>
  request(`/brands?limit=${Math.min(Math.max(limit, 1), 100)}`, brandSchema);
export const getBrand = (slug: string) =>
  request(`/brands/${encodeURIComponent(slug)}`, brandDetailSchema);
export const getStores = (city?: string) =>
  request(`/stores${city ? `?city=${encodeURIComponent(city)}` : ""}`, z.array(storeSchema));
export const getStore = (id: string) => request(`/stores/${encodeURIComponent(id)}`, storeSchema);
export const getPromotions = (page = 1) =>
  request(`/promotions/active?page=${page}&limit=12`, promotionPageSchema);
export const getPromotion = (id: string, page = 1) =>
  request(`/promotions/${encodeURIComponent(id)}?page=${page}&limit=12`, promotionDetailSchema);
export const getBlogCategories = () => request("/blog/categories", blogCategoriesSchema);
export const getBlogCategoryPosts = (id: string, page = 1) =>
  request(`/blog/posts?categoryId=${encodeURIComponent(id)}&page=${page}&limit=12`, postSchema);
export const getFaqs = () => request("/faqs", faqSchema);
export const getCmsPage = (slug: string) =>
  request(`/pages/${encodeURIComponent(slug)}`, pageSchema);
export const getReviews = (id: string, page = 1) =>
  request(
    `/customer/products/${encodeURIComponent(id)}/reviews?page=${page}&limit=5`,
    reviewsSchema,
    { cache: "no-store" },
  );
export const getFlashCards = (limit = 5) =>
  request(
    `/promotions/flash-sale/cards?limit=${Math.min(Math.max(limit, 1), 20)}`,
    flashCardsSchema,
  );
export const getFacets = (categoryId?: string) =>
  request(
    `/customer/products/facets${categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : ""}`,
    facetsSchema,
    {
      cache: "no-store",
    },
  );
export const getAvailability = (productId: string, variantId: string) =>
  request(
    `/customer/products/${encodeURIComponent(productId)}/availability?variantId=${encodeURIComponent(variantId)}`,
    availabilitySchema,
    { cache: "no-store" },
  );

export const getSuggestions = (query: string) =>
  request(`/customer/products/suggest?q=${encodeURIComponent(query)}&limit=6`, suggestionsSchema);
export const getSearchHints = (query: string) =>
  request(
    `/customer/products/search-hints?q=${encodeURIComponent(query)}&limit=5`,
    searchHintsSchema,
  );
export function findCategory(nodes: Category[], slug: string): Category | undefined {
  for (const node of nodes) {
    if (node.slug === slug) return node;
    const child = findCategory(node.children, slug);
    if (child) return child;
  }
}
