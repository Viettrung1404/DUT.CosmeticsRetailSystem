import { PrismaService } from '@infrastructure/database/prisma.service';
import type { AgentWishDraft } from '@prisma/client';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { commandHash, lockCommand, lockCustomer } from '../infrastructure/commands';
import type { WishlistService } from './wishlist.service';

// All methods run inside the caller's PrismaService transaction.
export class AgentWishlist {
  constructor(
    private db: PrismaService,
    private writer: Pick<WishlistService, 'change'>,
  ) {}
  async sale(id: string, name: string, slug: string) {
    const [item] = await this.db.$queryRaw<
      { brand_id: string | null }[]
    >`SELECT p.brand_id FROM products p
 JOIN categories c ON c.id=p.category_id WHERE p.id=${id}::uuid AND p.is_active AND c.is_active
 AND p.name=${name} AND p.slug=${slug} FOR SHARE OF p,c`;
    if (!item) return false;
    if (
      item.brand_id &&
      !(
        await this.db.$queryRaw<
          unknown[]
        >`SELECT id FROM brands WHERE id=${item.brand_id}::uuid AND is_active FOR SHARE`
      ).length
    )
      return false;
    return (
      (
        await this.db.$queryRaw<
          unknown[]
        >`SELECT id FROM product_variants WHERE product_id=${id}::uuid AND is_active LIMIT 1 FOR SHARE`
      ).length === 1
    );
  }
  async command(userId: string, customerId: string, d: AgentWishDraft) {
    const key = 'agent:' + d.id,
      productId = d.productId;
    const where = await lockCommand(this.db, userId, 'WISHLIST', key);
    const lookup = () => this.db.commandReceipt.findUnique({ where });
    const existing = await lookup();
    function matches(value: unknown) {
      const result = value as { productId?: string; isWishlisted?: boolean } | null;
      return result?.productId === productId && result.isWishlisted === true;
    }
    function check(receipt: typeof existing) {
      if (
        !receipt ||
        receipt.requestHash !== commandHash({ productId, desired: true }) ||
        !matches(receipt.result)
      )
        throw new ServiceUnavailableException();
      return receipt.id;
    }
    if (d.state === 'CONFIRMED') {
      if (check(existing) !== d.receiptId) throw new ServiceUnavailableException();
    } else if (existing) throw new ConflictException({ code: 'KEY_CONFLICT' });
    return async (checkLive: () => Promise<void>) => {
      await lockCustomer(this.db, customerId);
      await checkLive();
      const result = await this.writer.change(userId, key, productId, true);
      if (!matches(result)) throw new ServiceUnavailableException();
      return check(await lookup());
    };
  }
}
