import Link from "next/link";
import { getCategories } from "@/features/catalog/server";
import { ProductListing, type ListingParams } from "@/features/catalog/listing";
export async function generateMetadata({ searchParams }: { searchParams: Promise<ListingParams> }) {
  const query = (await searchParams).q?.trim().slice(0, 200);
  return {
    title: query ? `Tìm kiếm: ${query}` : "Tìm kiếm sản phẩm",
    robots: { index: false, follow: false },
  };
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<ListingParams>;
}) {
  const [params, categories] = await Promise.all([searchParams, getCategories()]);
  const query = params.q?.trim().slice(0, 200);
  if (!query)
    return (
      <main id="main-content" className="catalog-page site-container">
        <nav className="catalog-breadcrumb">
          <Link href="/">Trang chủ</Link> / Tìm kiếm
        </nav>
        <h1>Tìm sản phẩm bạn yêu thích</h1>
        <form action="/search" className="search-page-form">
          <input
            name="q"
            type="search"
            aria-label="Tìm sản phẩm"
            placeholder={process.env.NEXT_PUBLIC_INTELLIGENT_SEARCH === "true"
              ? "Ví dụ, sữa rửa mặt da dầu dưới 200k"
              : "Nhập tên sản phẩm hoặc thương hiệu"}
            required
            maxLength={200}
          />
          <button className="button">Tìm kiếm</button>
        </form>
        {process.env.SEARCH_DEMO === "true" && (
          <section style={{ display: "grid", gap: 14, marginBlock: 24 }}>
            <strong>Tìm theo nhu cầu · Demo chỉ đọc</strong>
            {[
              "Serum cấp ẩm da khô dưới 200k",
              "Sữa rửa mặt da dầu dưới 200k",
              "Kem chống nắng nhẹ mặt, không nâng tone, phù hợp da dầu, giá sinh viên",
            ].map((q) => (
              <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} prefetch={false}>
                {q} →
              </Link>
            ))}
          </section>
        )}
      </main>
    );
  return (
    <ProductListing
      title={`Kết quả tìm kiếm cho “${query}”`}
      intro={process.env.SEARCH_DEMO === "true"
        ? "Demo chỉ đọc · Xếp hạng theo nhu cầu trên dữ liệu mẫu của GlowUp"
        : "Khám phá sản phẩm phù hợp với bạn"}
      base="/search"
      params={{ ...params, q: query }}
      categories={categories}
    />
  );
}
