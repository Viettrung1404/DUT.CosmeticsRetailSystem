import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BundleAvailability,
  BundleEntity,
  BundleWithStock,
  discontinuedItems,
  BundleItemAvailability,
  BundleItemEntity,
} from '../../domain/entities/bundle.entity';

export class BundleItemResponseDto {
  @ApiProperty() variantId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiPropertyOptional() variantName: string | null;
  @ApiProperty({ description: 'Số lượng món trong 1 combo' }) quantity: number;
  @ApiProperty({ description: 'Giá lẻ hiện tại của món' }) listPrice: number;
  @ApiProperty({ description: 'Biến thể còn kinh doanh' }) isActive: boolean;
  @ApiProperty({ description: 'Sản phẩm cha còn kinh doanh' }) productActive: boolean;

  static fromDomain(item: BundleItemEntity): BundleItemResponseDto {
    return Object.assign(new BundleItemResponseDto(), item);
  }
}

export class BundleResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'COMBO-DUONG-DA' }) code: string;
  @ApiProperty() name: string;
  @ApiProperty({ description: 'Giá bán cả combo' }) price: number;
  @ApiProperty({ description: 'Tổng giá lẻ các món (để so với giá combo)' }) listTotal: number;
  @ApiProperty() isActive: boolean;
  @ApiPropertyOptional() startDate: Date | null;
  @ApiPropertyOptional() endDate: Date | null;
  @ApiProperty({ enum: ['POS', 'ONLINE', 'ALL'] }) channels: string;
  @ApiPropertyOptional() imageUrl: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty({ type: [BundleItemResponseDto] }) items: BundleItemResponseDto[];
  @ApiProperty({ description: 'Có món thành phần đã ngừng kinh doanh (combo không bán được)' })
  hasDiscontinuedItem: boolean;
  @ApiPropertyOptional({ description: 'Số combo bán được tại cửa hàng (chỉ có khi truyền storeId)' })
  availableBundles: number | null;

  static fromDomain(bundle: BundleEntity | BundleWithStock): BundleResponseDto {
    const dto = new BundleResponseDto();
    dto.id = bundle.id;
    dto.code = bundle.code;
    dto.name = bundle.name;
    dto.price = bundle.price;
    dto.listTotal = bundle.items.reduce((s, i) => s + i.listPrice * i.quantity, 0);
    dto.isActive = bundle.isActive;
    dto.startDate = bundle.startDate;
    dto.endDate = bundle.endDate;
    dto.channels = bundle.channels;
    dto.imageUrl = bundle.imageUrl;
    dto.createdAt = bundle.createdAt;
    dto.updatedAt = bundle.updatedAt;
    dto.items = bundle.items.map(BundleItemResponseDto.fromDomain);
    dto.hasDiscontinuedItem = discontinuedItems(bundle).length > 0;
    dto.availableBundles = 'availableBundles' in bundle ? bundle.availableBundles : null;
    return dto;
  }
}

export class BundleItemAvailabilityResponseDto {
  @ApiProperty() variantId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiPropertyOptional() variantName: string | null;
  @ApiProperty() quantityPerBundle: number;
  @ApiProperty({ description: 'Tồn bán được của món (tồn - giữ chỗ - lô hết hạn)' }) sellable: number;
  @ApiProperty({ description: 'Số combo tối đa nếu chỉ xét món này' }) bundlesFromThisItem: number;
}

export class BundleAvailabilityResponseDto {
  @ApiProperty() bundleId: string;
  @ApiProperty() storeId: string;
  @ApiProperty({ description: 'Số combo bán được = min(tồn món / số lượng món trong combo)' })
  availableBundles: number;
  @ApiPropertyOptional({ description: 'Lý do không bán được (món ngừng kinh doanh)' })
  blockedReason: string | null;
  @ApiPropertyOptional({ description: 'Món đang giới hạn số combo' }) limitingVariantId: string | null;
  @ApiProperty({ type: [BundleItemAvailabilityResponseDto] }) items: BundleItemAvailability[];

  static fromDomain(a: BundleAvailability): BundleAvailabilityResponseDto {
    return Object.assign(new BundleAvailabilityResponseDto(), a);
  }
}
