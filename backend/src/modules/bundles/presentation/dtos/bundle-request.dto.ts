import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageOptionsDto } from '@core/common/pagination.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;
const CHANNELS = ['POS', 'ONLINE', 'ALL'] as const;

export class BundleItemDto {
  @ApiProperty({ description: 'Biến thể sản phẩm thành phần' })
  @IsUUID('all', { message: 'variantId không hợp lệ' })
  readonly variantId: string;

  @ApiProperty({ example: 2, description: 'Số lượng món này trong 1 combo' })
  @IsInt({ message: 'Số lượng phải là số nguyên' })
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(99, { message: 'Số lượng tối đa là 99' })
  readonly quantity: number;
}

export class CreateBundleDto {
  @ApiProperty({ example: 'COMBO-DUONG-DA' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Mã combo không được để trống' })
  @MaxLength(50, { message: 'Mã combo tối đa 50 ký tự' })
  readonly code: string;

  @ApiProperty({ example: 'Combo dưỡng da cơ bản' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Tên combo không được để trống' })
  @MaxLength(255, { message: 'Tên combo tối đa 255 ký tự' })
  readonly name: string;

  @ApiProperty({ example: 450000, description: 'Giá bán cả combo (không cao hơn tổng giá lẻ các món)' })
  @IsNumber({ maxDecimalPlaces: 0 }, { message: 'Giá combo phải là số nguyên (đồng)' })
  @Min(0, { message: 'Giá combo không được âm' })
  @Max(1_000_000_000, { message: 'Giá combo quá lớn' })
  readonly price: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  readonly isActive?: boolean;

  @ApiPropertyOptional({ description: 'Bắt đầu bán (ISO 8601); bỏ trống là bán ngay' })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'startDate không hợp lệ' })
  readonly startDate?: Date | null;

  @ApiPropertyOptional({ description: 'Kết thúc bán (ISO 8601); bỏ trống là không giới hạn' })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'endDate không hợp lệ' })
  readonly endDate?: Date | null;

  @ApiPropertyOptional({ enum: CHANNELS, default: 'POS', description: 'Kênh được bán combo' })
  @IsOptional()
  @IsIn(CHANNELS, { message: 'channels chỉ nhận POS, ONLINE hoặc ALL' })
  readonly channels?: (typeof CHANNELS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  readonly imageUrl?: string | null;

  @ApiProperty({ type: [BundleItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Combo cần có ít nhất một sản phẩm thành phần' })
  @ArrayMaxSize(30, { message: 'Combo tối đa 30 sản phẩm thành phần' })
  @ValidateNested({ each: true })
  @Type(() => BundleItemDto)
  readonly items: BundleItemDto[];
}

export class UpdateBundleDto extends PartialType(OmitType(CreateBundleDto, ['items'] as const)) {}

export class UpsertBundleItemDto {
  @ApiProperty({ example: 2, description: 'Số lượng món trong 1 combo (đã có thì đổi số lượng)' })
  @IsInt({ message: 'Số lượng phải là số nguyên' })
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(99, { message: 'Số lượng tối đa là 99' })
  readonly quantity: number;
}

export class AddBundleItemDto extends BundleItemDto {}

export class GetBundlesQueryDto extends PageOptionsDto {
  @ApiPropertyOptional({ description: 'Tìm theo mã hoặc tên combo' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  readonly search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toBool)
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  readonly isActive?: boolean;

  @ApiPropertyOptional({ description: 'Có truyền thì kèm số combo bán được tại cửa hàng này' })
  @IsOptional()
  @IsUUID('all', { message: 'storeId không hợp lệ' })
  readonly storeId?: string;
}

export class BundleAvailabilityQueryDto {
  @ApiProperty({ description: 'Cửa hàng cần tính số combo bán được' })
  @IsUUID('all', { message: 'storeId không hợp lệ' })
  readonly storeId: string;
}
