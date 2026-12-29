-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "bundle_group" UUID,
ADD COLUMN     "bundle_id" UUID,
ADD COLUMN     "bundle_quantity" INTEGER;

-- CreateTable
CREATE TABLE "product_bundles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "start_date" TIMESTAMPTZ,
    "end_date" TIMESTAMPTZ,
    "channels" VARCHAR(10) NOT NULL DEFAULT 'POS',
    "image_url" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_bundles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_bundle_items" (
    "id" UUID NOT NULL,
    "bundle_id" UUID NOT NULL,
    "product_variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_bundle_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_bundles_code_key" ON "product_bundles"("code");

-- CreateIndex
CREATE INDEX "product_bundles_is_active_channels_idx" ON "product_bundles"("is_active", "channels");

-- CreateIndex
CREATE INDEX "product_bundle_items_product_variant_id_idx" ON "product_bundle_items"("product_variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_bundle_items_bundle_id_product_variant_id_key" ON "product_bundle_items"("bundle_id", "product_variant_id");

-- CreateIndex
CREATE INDEX "order_items_bundle_id_idx" ON "order_items"("bundle_id");

-- CreateIndex
CREATE INDEX "order_items_bundle_group_idx" ON "order_items"("bundle_group");

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "product_bundles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_bundle_items" ADD CONSTRAINT "product_bundle_items_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "product_bundles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_bundle_items" ADD CONSTRAINT "product_bundle_items_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rang buoc nghiep vu combo (CHECK, Prisma khong bieu dien duoc)
ALTER TABLE "product_bundles" ADD CONSTRAINT "chk_product_bundles_price" CHECK ("price" >= 0);
ALTER TABLE "product_bundles" ADD CONSTRAINT "chk_product_bundles_channels" CHECK ("channels" IN ('POS', 'ONLINE', 'ALL'));
ALTER TABLE "product_bundles" ADD CONSTRAINT "chk_product_bundles_dates" CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date");
ALTER TABLE "product_bundle_items" ADD CONSTRAINT "chk_product_bundle_items_quantity" CHECK ("quantity" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "chk_order_items_bundle_quantity" CHECK ("bundle_quantity" IS NULL OR "bundle_quantity" > 0);
