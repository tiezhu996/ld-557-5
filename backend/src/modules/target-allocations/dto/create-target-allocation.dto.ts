import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString, Min } from 'class-validator';

export class CreateTargetAllocationDto {
  @ApiProperty({ example: 'AAPL' })
  @IsString()
  symbol: string;

  @ApiProperty({ example: 40, description: '目标权重百分比 (0-100)' })
  @IsNumber()
  @Min(0)
  targetWeight: number;
}
