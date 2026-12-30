-- CreateTable
CREATE TABLE "promotion_plans" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "start_day" DATE NOT NULL,
    "end_day" DATE NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'SENT',
    "note" TEXT,
    "change_note" VARCHAR(255),
    "details" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotion_plans_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "promotions" ADD COLUMN "plan_id" UUID;

-- CreateIndex
CREATE INDEX "promotion_plans_end_day_idx" ON "promotion_plans"("end_day");

-- CreateIndex
CREATE INDEX "promotions_plan_id_idx" ON "promotions"("plan_id");

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "promotion_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
