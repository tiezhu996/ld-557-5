import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, Min } from 'class-validator';

export class UpdateTargetAllocationDto {
  @ApiProperty({ example: 50, description: '目标权重百分比 (0-100)', required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  targetWeight?: number;
}
