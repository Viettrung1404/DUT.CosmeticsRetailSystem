import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAY_MESSAGE = 'Ngày phải có dạng YYYY-MM-DD';

export class PlanStoreEditDto {
  @ApiProperty()
  @IsUUID()
  readonly storeId: string;

  @ApiProperty({ example: 40, description: 'Số cái cửa hàng cần xin thêm, do Admin sửa' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  readonly askQty: number;
}

export class PlanGroupDto {
  @ApiProperty({ description: 'Nhóm hàng gốc (danh mục không có cha)' })
  @IsUUID()
  readonly categoryId: string;

  @ApiProperty({ example: 15, description: 'Mức giảm %, 0 là không giảm' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(90, { message: 'Mức giảm tối đa 90%' })
  readonly percent: number;

  @ApiPropertyOptional({ example: 1.8, description: 'Dự kiến bán gấp mấy lần; bỏ trống thì lấy theo các đợt trước' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1, { message: 'Số lần bán dự kiến phải từ 1 trở lên' })
  @Max(20)
  readonly multiplier?: number;

  @ApiPropertyOptional({ example: 440, description: 'Số cái kho đặt thêm, do Admin sửa' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  readonly orderQty?: number;

  @ApiPropertyOptional({ type: [PlanStoreEditDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PlanStoreEditDto)
  readonly stores?: PlanStoreEditDto[];
}

export class PlanDatesDto {
  @ApiProperty({ example: '2026-12-30' })
  @Matches(DAY, { message: DAY_MESSAGE })
  readonly startDay: string;

  @ApiProperty({ example: '2026-12-31', description: 'Ngày cuối, tính cả ngày này' })
  @Matches(DAY, { message: DAY_MESSAGE })
  readonly endDay: string;
}

export class PreviewPlanDto extends PlanDatesDto {
  @ApiProperty({ type: [PlanGroupDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PlanGroupDto)
  readonly groups: PlanGroupDto[];
}

export class CreatePlanDto extends PreviewPlanDto {
  @ApiProperty({ example: 'Khuyến mãi cuối năm' })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  readonly name: string;

  @ApiPropertyOptional({ example: 'Ưu tiên bán lô sắp cận date trước' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  readonly note?: string;
}
