import { BundleChannel, BundleEntity } from '../entities/bundle.entity';

export const BUNDLE_REPOSITORY = Symbol('IBundleRepository');

export interface BundleListQuery {
  page: number;
  limit: number;
  search?: string;
  isActive?: boolean;
  // Chỉ lấy combo đang trong thời gian bán và bán được ở kênh này
  sellableChannel?: 'POS' | 'ONLINE';
  now?: Date;
}

export interface BundleWriteData {
  code?: string;
  name?: string;
  price?: number;
  isActive?: boolean;
  startDate?: Date | null;
  endDate?: Date | null;
  channels?: BundleChannel;
  imageUrl?: string | null;
}

export interface BundleItemInput {
  variantId: string;
  quantity: number;
}

export interface BundleVariantInfo {
  id: string;
  price: number;
  isActive: boolean;
}

export interface BundleStock {
  variantId: string;
  sellable: number;
}

export interface IBundleRepository {
  list(query: BundleListQuery): Promise<{ items: BundleEntity[]; total: number }>;
  findById(id: string): Promise<BundleEntity | null>;
  codeExists(code: string, excludeId?: string): Promise<boolean>;
  findVariants(variantIds: string[]): Promise<BundleVariantInfo[]>;
  create(data: Required<Pick<BundleWriteData, 'code' | 'name' | 'price'>> & BundleWriteData, items: BundleItemInput[]): Promise<BundleEntity>;
  update(id: string, data: BundleWriteData): Promise<BundleEntity>;
  upsertItem(bundleId: string, item: BundleItemInput): Promise<void>;
  removeItem(bundleId: string, variantId: string): Promise<void>;
  countSoldLines(bundleId: string): Promise<number>;
  delete(id: string): Promise<void>;
  // Tồn bán được của từng biến thể tại một cửa hàng (tồn - giữ chỗ - lô hết hạn)
  sellableStock(storeId: string, variantIds: string[], now: Date): Promise<BundleStock[]>;
  storeExists(storeId: string): Promise<boolean>;
}
