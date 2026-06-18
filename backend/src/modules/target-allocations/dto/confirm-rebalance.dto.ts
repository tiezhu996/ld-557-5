import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsBoolean, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ConfirmRebalanceItemDto {
  @ApiProperty({ example: 1 })
  suggestionId: number;

  @ApiProperty({ example: true, description: '是否确认执行该建议' })
  @IsBoolean()
  confirmed: boolean;
}

export class ConfirmRebalanceDto {
  @ApiProperty({ type: [ConfirmRebalanceItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmRebalanceItemDto)
  items: ConfirmRebalanceItemDto[];
}
