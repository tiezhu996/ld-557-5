import { Module } from '@nestjs/common';
import { HoldingsModule } from '../holdings/holdings.module';
import { MarketModule } from '../market/market.module';
import { PortfoliosModule } from '../portfolios/portfolios.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { TargetAllocationsController } from './target-allocations.controller';
import { TargetAllocationsService } from './target-allocations.service';

@Module({
  imports: [PortfoliosModule, HoldingsModule, MarketModule, TransactionsModule],
  controllers: [TargetAllocationsController],
  providers: [TargetAllocationsService],
  exports: [TargetAllocationsService],
})
export class TargetAllocationsModule {}
