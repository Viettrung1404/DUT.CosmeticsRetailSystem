export type BundleChannel = 'POS' | 'ONLINE' | 'ALL';

export interface BundleItemEntity {
  variantId: string;
  quantity: number;
  sku: string;
  productName: string;
  variantName: string | null;
  listPrice: number;
  isActive: boolean;
  productActive: boolean;
}

export interface BundleEntity {
  id: string;
  code: string;
  name: string;
  price: number;
  isActive: boolean;
  startDate: Date | null;
  endDate: Date | null;
  channels: BundleChannel;
  imageUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: BundleItemEntity[];
}

export type BundleWithStock = BundleEntity & { availableBundles: number | null };

export const discontinuedItems = (bundle: BundleEntity): BundleItemEntity[] =>
  bundle.items.filter((i) => !i.isActive || !i.productActive);

export interface BundleItemAvailability {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string | null;
  quantityPerBundle: number;
  sellable: number;
  bundlesFromThisItem: number;
}

export interface BundleAvailability {
  bundleId: string;
  storeId: string;
  availableBundles: number;
  blockedReason: string | null;
  limitingVariantId: string | null;
  items: BundleItemAvailability[];
}
