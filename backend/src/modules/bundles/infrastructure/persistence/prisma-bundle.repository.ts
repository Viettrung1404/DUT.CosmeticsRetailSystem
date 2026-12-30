import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { startOfVnToday } from '@core/utils/expiry-policy.util';
import { BundleChannel, BundleEntity } from '../../domain/entities/bundle.entity';
import {
  BundleItemInput,
  BundleListQuery,
  BundleStock,
  BundleVariantInfo,
  BundleWriteData,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';

const include = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      variant: {
        select: {
          sku: true,
          price: true,
          isActive: true,
          option1Value: true,
          option2Value: true,
          option3Value: true,
          product: { select: { name: true, isActive: true } },
        },
      },
    },
  },
} satisfies Prisma.ProductBundleInclude;

type BundleRow = Prisma.ProductBundleGetPayload<{ include: typeof include }>;

const toEntity = (row: BundleRow): BundleEntity => ({
  id: row.id,
  code: row.code,
  name: row.name,
  price: Number(row.price),
  isActive: row.isActive,
  startDate: row.startDate,
  endDate: row.endDate,
  channels: row.channels as BundleChannel,
  imageUrl: row.imageUrl,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  items: row.items.map((i) => {
    const options = [i.variant.option1Value, i.variant.option2Value, i.variant.option3Value].filter(Boolean);
    return {
      variantId: i.productVariantId,
      quantity: i.quantity,
      sku: i.variant.sku,
      productName: i.variant.product.name,
      variantName: options.length ? options.join(' / ') : null,
      listPrice: Number(i.variant.price),
      isActive: i.variant.isActive,
      productActive: i.variant.product.isActive,
    };
  }),
});

@Injectable()
export class PrismaBundleRepository implements IBundleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: BundleListQuery): Promise<{ items: BundleEntity[]; total: number }> {
    const now = query.now ?? new Date();
    const where: Prisma.ProductBundleWhereInput = {
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(query.sellableChannel
        ? {
            channels: { in: [query.sellableChannel, 'ALL'] },
            AND: [
              { OR: [{ startDate: null }, { startDate: { lte: now } }] },
              { OR: [{ endDate: null }, { endDate: { gte: now } }] },
            ],
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.productBundle.findMany({
        where,
        include,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.productBundle.count({ where }),
    ]);
    return { items: rows.map(toEntity), total };
  }

  async findById(id: string): Promise<BundleEntity | null> {
    const row = await this.prisma.productBundle.findUnique({ where: { id }, include });
    return row ? toEntity(row) : null;
  }

  async codeExists(code: string, excludeId?: string): Promise<boolean> {
    const found = await this.prisma.productBundle.findFirst({
      where: { code, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return !!found;
  }

  async findVariants(variantIds: string[]): Promise<BundleVariantInfo[]> {
    const rows = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      select: { id: true, price: true, isActive: true },
    });
    return rows.map((r) => ({ id: r.id, price: Number(r.price), isActive: r.isActive }));
  }

  async create(
    data: Parameters<IBundleRepository['create']>[0],
    items: BundleItemInput[],
  ): Promise<BundleEntity> {
    const row = await this.prisma.productBundle.create({
      data: {
        code: data.code,
        name: data.name,
        price: data.price,
        isActive: data.isActive ?? true,
        startDate: data.startDate ?? null,
        endDate: data.endDate ?? null,
        channels: data.channels ?? 'POS',
        imageUrl: data.imageUrl ?? null,
        items: {
          create: items.map((i) => ({ productVariantId: i.variantId, quantity: i.quantity })),
        },
      },
      include,
    });
    return toEntity(row);
  }

  async update(id: string, data: BundleWriteData): Promise<BundleEntity> {
    const row = await this.prisma.productBundle.update({ where: { id }, data, include });
    return toEntity(row);
  }

  async upsertItem(bundleId: string, item: BundleItemInput): Promise<void> {
    await this.prisma.productBundleItem.upsert({
      where: { bundleId_productVariantId: { bundleId, productVariantId: item.variantId } },
      create: { bundleId, productVariantId: item.variantId, quantity: item.quantity },
      update: { quantity: item.quantity },
    });
  }

  async removeItem(bundleId: string, variantId: string): Promise<void> {
    await this.prisma.productBundleItem.delete({
      where: { bundleId_productVariantId: { bundleId, productVariantId: variantId } },
    });
  }

  countSoldLines(bundleId: string): Promise<number> {
    return this.prisma.orderItem.count({ where: { bundleId } });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.productBundle.delete({ where: { id } });
  }

  async sellableStock(storeId: string, variantIds: string[], now: Date): Promise<BundleStock[]> {
    const today = startOfVnToday(now);
    const [inventory, batches] = await Promise.all([
      this.prisma.inventory.findMany({
        where: { storeId, productVariantId: { in: variantIds } },
        select: { productVariantId: true, quantity: true, reservedQuantity: true },
      }),
      this.prisma.batch.findMany({
        where: {
          storeId,
          productVariantId: { in: variantIds },
          isActive: true,
          quantity: { gt: 0 },
          expiryDate: { lt: today },
        },
        select: { productVariantId: true, quantity: true },
      }),
    ]);
    return variantIds.map((variantId) => {
      const inv = inventory.find((i) => i.productVariantId === variantId);
      const expired = batches
        .filter((b) => b.productVariantId === variantId)
        .reduce((sum, b) => sum + b.quantity, 0);
      return {
        variantId,
        sellable: Math.max(0, (inv?.quantity ?? 0) - (inv?.reservedQuantity ?? 0) - expired),
      };
    });
  }

  async storeExists(storeId: string): Promise<boolean> {
    return (await this.prisma.store.count({ where: { id: storeId } })) > 0;
  }
}
