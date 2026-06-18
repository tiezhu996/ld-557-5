import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUserDecorator } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../types/request';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ConfirmRebalanceDto } from './dto/confirm-rebalance.dto';
import { CreateTargetAllocationDto } from './dto/create-target-allocation.dto';
import { UpdateTargetAllocationDto } from './dto/update-target-allocation.dto';
import { TargetAllocationsService } from './target-allocations.service';

@ApiTags('target-allocations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('portfolios/:portfolioId/target-allocations')
export class TargetAllocationsController {
  constructor(private readonly targetAllocationsService: TargetAllocationsService) {}

  @Get()
  list(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.listByPortfolio(portfolioId, user);
  }

  @Get(':id')
  detail(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Param('id', ParseIntPipe) id: number,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.findOwned(id, user);
  }

  @Post()
  create(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Body() dto: CreateTargetAllocationDto,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.create(portfolioId, dto, user);
  }

  @Post('batch')
  batchCreate(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Body() dtos: CreateTargetAllocationDto[],
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.batchCreate(portfolioId, dtos, user);
  }

  @Put(':id')
  update(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTargetAllocationDto,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.update(id, dto, user);
  }

  @Delete(':id')
  delete(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Param('id', ParseIntPipe) id: number,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.delete(id, user);
  }

  @Get('analysis/deviations')
  deviations(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.calculateDeviations(portfolioId, user);
  }

  @Get('analysis/suggestions')
  suggestions(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Query('threshold') threshold: string,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    const t = threshold !== undefined ? Number(threshold) : 1;
    return this.targetAllocationsService.generateSuggestions(portfolioId, user, t);
  }

  @Post('rebalance/confirm')
  confirmRebalance(
    @Param('portfolioId', ParseIntPipe) portfolioId: number,
    @Body() dto: ConfirmRebalanceDto,
    @CurrentUserDecorator() user: CurrentUser,
  ) {
    return this.targetAllocationsService.confirmAndCreateDrafts(portfolioId, dto, user);
  }
}
