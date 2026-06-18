import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { TransactionType } from '../../constants/enums';
import { CurrentUser } from '../../types/request';
import { HoldingsService, HoldingRecord } from '../holdings/holdings.service';
import { MarketService } from '../market/market.service';
import { PortfoliosService } from '../portfolios/portfolios.service';
import { TransactionsService, TransactionRecord } from '../transactions/transactions.service';
import { CreateTargetAllocationDto } from './dto/create-target-allocation.dto';
import { UpdateTargetAllocationDto } from './dto/update-target-allocation.dto';
import { ConfirmRebalanceDto } from './dto/confirm-rebalance.dto';

export interface TargetAllocationRecord {
  id: number;
  portfolioId: number;
  symbol: string;
  targetWeight: number;
  createdAt: string;
  updatedAt: string;
}

export interface AllocationDeviation {
  symbol: string;
  name: string;
  currentValue: number;
  currentWeight: number;
  targetWeight: number;
  deviation: number;
  deviationPercent: number;
  targetValue: number;
  diffValue: number;
  currentPrice: number;
  currentQuantity: number;
  suggestedQuantity: number;
}

export interface RebalanceSuggestion {
  id: number;
  symbol: string;
  name: string;
  action: 'BUY' | 'SELL' | 'HOLD';
  quantity: number;
  price: number;
  estimatedValue: number;
  deviation: number;
  deviationPercent: number;
  reason: string;
}

export interface DraftTransaction {
  symbol: string;
  type: TransactionType;
  quantity: number;
  price: number;
  fee: number;
  estimatedTotal: number;
}

@Injectable()
export class TargetAllocationsService {
  private readonly allocations: TargetAllocationRecord[] = [];
  private nextId = 1;
  private nextSuggestionId = 1;

  constructor(
    private readonly portfoliosService: PortfoliosService,
    private readonly holdingsService: HoldingsService,
    private readonly marketService: MarketService,
    private readonly transactionsService: TransactionsService,
  ) {}

  listByPortfolio(portfolioId: number, user: CurrentUser) {
    this.portfoliosService.findOwned(portfolioId, user);
    return this.allocations.filter((item) => item.portfolioId === portfolioId);
  }

  findOwned(id: number, user: CurrentUser) {
    const allocation = this.allocations.find((item) => item.id === id);
    if (!allocation) throw new NotFoundException('target allocation not found');
    this.portfoliosService.findOwned(allocation.portfolioId, user);
    return allocation;
  }

  create(portfolioId: number, dto: CreateTargetAllocationDto, user: CurrentUser) {
    this.portfoliosService.findOwned(portfolioId, user);
    this.marketService.quote(dto.symbol);

    const existing = this.allocations.find(
      (item) => item.portfolioId === portfolioId && item.symbol.toUpperCase() === dto.symbol.toUpperCase(),
    );
    if (existing) {
      throw new BadRequestException('target allocation for this symbol already exists');
    }

    const currentTotal = this.allocations
      .filter((item) => item.portfolioId === portfolioId)
      .reduce((sum, item) => sum + item.targetWeight, 0);
    if (currentTotal + dto.targetWeight > 100) {
      throw new BadRequestException('total target weight cannot exceed 100%');
    }

    const now = new Date().toISOString();
    const allocation: TargetAllocationRecord = {
      id: this.nextId++,
      portfolioId,
      symbol: dto.symbol.toUpperCase(),
      targetWeight: dto.targetWeight,
      createdAt: now,
      updatedAt: now,
    };
    this.allocations.push(allocation);
    return allocation;
  }

  batchCreate(portfolioId: number, dtos: CreateTargetAllocationDto[], user: CurrentUser) {
    this.portfoliosService.findOwned(portfolioId, user);

    const totalWeight = dtos.reduce((sum, dto) => sum + dto.targetWeight, 0);
    if (Math.abs(totalWeight - 100) > 0.01) {
      throw new BadRequestException(`total target weight must equal 100%, current: ${totalWeight}%`);
    }

    const symbols = dtos.map((dto) => dto.symbol.toUpperCase());
    const duplicates = symbols.filter((s, i) => symbols.indexOf(s) !== i);
    if (duplicates.length > 0) {
      throw new BadRequestException(`duplicate symbols: ${[...new Set(duplicates)].join(', ')}`);
    }

    dtos.forEach((dto) => this.marketService.quote(dto.symbol));

    const existing = this.allocations.filter((item) => item.portfolioId === portfolioId);
    existing.forEach((item) => {
      const idx = this.allocations.findIndex((a) => a.id === item.id);
      this.allocations.splice(idx, 1);
    });

    const now = new Date().toISOString();
    const created: TargetAllocationRecord[] = [];
    dtos.forEach((dto) => {
      const allocation: TargetAllocationRecord = {
        id: this.nextId++,
        portfolioId,
        symbol: dto.symbol.toUpperCase(),
        targetWeight: dto.targetWeight,
        createdAt: now,
        updatedAt: now,
      };
      this.allocations.push(allocation);
      created.push(allocation);
    });

    return created;
  }

  update(id: number, dto: UpdateTargetAllocationDto, user: CurrentUser) {
    const allocation = this.findOwned(id, user);
    if (dto.targetWeight !== undefined) {
      const others = this.allocations.filter(
        (item) => item.portfolioId === allocation.portfolioId && item.id !== id,
      );
      const total = others.reduce((sum, item) => sum + item.targetWeight, 0);
      if (total + dto.targetWeight > 100) {
        throw new BadRequestException('total target weight cannot exceed 100%');
      }
      allocation.targetWeight = dto.targetWeight;
    }
    allocation.updatedAt = new Date().toISOString();
    return allocation;
  }

  delete(id: number, user: CurrentUser) {
    const allocation = this.findOwned(id, user);
    const index = this.allocations.findIndex((item) => item.id === id);
    this.allocations.splice(index, 1);
    return { deleted: true, id };
  }

  calculateDeviations(portfolioId: number, user: CurrentUser): {
    portfolioValue: number;
    targetAllocationsTotalWeight: number;
    deviations: AllocationDeviation[];
  } {
    this.portfoliosService.findOwned(portfolioId, user);

    const portfolio = this.portfoliosService.findOwned(portfolioId, user);
    const holdings = this.holdingsService.listByPortfolio(portfolioId, user) as HoldingRecord[];
    const targets = this.allocations.filter((item) => item.portfolioId === portfolioId);

    const portfolioValue = portfolio.totalValue;
    const targetsTotalWeight = targets.reduce((sum, t) => sum + t.targetWeight, 0);

    const deviations: AllocationDeviation[] = [];

    for (const target of targets) {
      const quote = this.marketService.quote(target.symbol);
      const holding = holdings.find((h) => h.symbol.toUpperCase() === target.symbol.toUpperCase());

      const currentQuantity = holding ? Number(holding.quantity) : 0;
      const currentPrice = quote.price;
      const currentValue = currentQuantity * currentPrice;
      const currentWeight = portfolioValue > 0 ? (currentValue / portfolioValue) * 100 : 0;
      const targetValue = (portfolioValue * target.targetWeight) / 100;
      const diffValue = targetValue - currentValue;
      const deviation = target.targetWeight - currentWeight;
      const deviationPercent = target.targetWeight > 0 ? (deviation / target.targetWeight) * 100 : 0;
      const suggestedQuantity = currentPrice > 0 ? diffValue / currentPrice : 0;

      deviations.push({
        symbol: target.symbol,
        name: quote.name,
        currentValue: Number(currentValue.toFixed(2)),
        currentWeight: Number(currentWeight.toFixed(4)),
        targetWeight: target.targetWeight,
        deviation: Number(deviation.toFixed(4)),
        deviationPercent: Number(deviationPercent.toFixed(2)),
        targetValue: Number(targetValue.toFixed(2)),
        diffValue: Number(diffValue.toFixed(2)),
        currentPrice: Number(currentPrice.toFixed(4)),
        currentQuantity: Number(currentQuantity.toFixed(6)),
        suggestedQuantity: Number(suggestedQuantity.toFixed(6)),
      });
    }

    for (const holding of holdings) {
      const exists = targets.find((t) => t.symbol.toUpperCase() === holding.symbol.toUpperCase());
      if (!exists) {
        const quote = this.marketService.quote(holding.symbol);
        const currentValue = Number(holding.quantity) * Number(holding.currentPrice);
        const currentWeight = portfolioValue > 0 ? (currentValue / portfolioValue) * 100 : 0;

        deviations.push({
          symbol: holding.symbol,
          name: quote.name,
          currentValue: Number(currentValue.toFixed(2)),
          currentWeight: Number(currentWeight.toFixed(4)),
          targetWeight: 0,
          deviation: Number((-currentWeight).toFixed(4)),
          deviationPercent: -100,
          targetValue: 0,
          diffValue: Number((-currentValue).toFixed(2)),
          currentPrice: Number(holding.currentPrice),
          currentQuantity: Number(holding.quantity),
          suggestedQuantity: Number((-Number(holding.quantity)).toFixed(6)),
        });
      }
    }

    return {
      portfolioValue: Number(portfolioValue.toFixed(2)),
      targetAllocationsTotalWeight: Number(targetsTotalWeight.toFixed(2)),
      deviations,
    };
  }

  generateSuggestions(portfolioId: number, user: CurrentUser, threshold = 1): {
    summary: {
      portfolioValue: number;
      totalDeviation: number;
      buyCount: number;
      sellCount: number;
      holdCount: number;
    };
    suggestions: RebalanceSuggestion[];
  } {
    const { portfolioValue, deviations } = this.calculateDeviations(portfolioId, user);

    const suggestions: RebalanceSuggestion[] = [];
    let buyCount = 0;
    let sellCount = 0;
    let holdCount = 0;

    for (const dev of deviations) {
      const absDeviation = Math.abs(dev.deviationPercent);

      if (absDeviation <= threshold) {
        holdCount++;
        suggestions.push({
          id: this.nextSuggestionId++,
          symbol: dev.symbol,
          name: dev.name,
          action: 'HOLD',
          quantity: 0,
          price: dev.currentPrice,
          estimatedValue: 0,
          deviation: dev.deviation,
          deviationPercent: dev.deviationPercent,
          reason: `偏离度 ${absDeviation.toFixed(2)}% 在阈值 ${threshold}% 以内，无需调整`,
        });
        continue;
      }

      if (dev.suggestedQuantity > 0) {
        buyCount++;
        suggestions.push({
          id: this.nextSuggestionId++,
          symbol: dev.symbol,
          name: dev.name,
          action: 'BUY',
          quantity: Math.abs(Number(dev.suggestedQuantity.toFixed(6))),
          price: dev.currentPrice,
          estimatedValue: Number((dev.suggestedQuantity * dev.currentPrice).toFixed(2)),
          deviation: dev.deviation,
          deviationPercent: dev.deviationPercent,
          reason: `当前权重 ${dev.currentWeight.toFixed(2)}% 低于目标 ${dev.targetWeight}%，建议买入补足仓位`,
        });
      } else if (dev.suggestedQuantity < 0) {
        sellCount++;
        suggestions.push({
          id: this.nextSuggestionId++,
          symbol: dev.symbol,
          name: dev.name,
          action: 'SELL',
          quantity: Math.abs(Number(dev.suggestedQuantity.toFixed(6))),
          price: dev.currentPrice,
          estimatedValue: Number(Math.abs(dev.suggestedQuantity * dev.currentPrice).toFixed(2)),
          deviation: dev.deviation,
          deviationPercent: dev.deviationPercent,
          reason: dev.targetWeight === 0
            ? `该资产无目标配置，建议全部卖出`
            : `当前权重 ${dev.currentWeight.toFixed(2)}% 高于目标 ${dev.targetWeight}%，建议卖出减仓`,
        });
      }
    }

    const totalDeviation = deviations.reduce((sum, d) => sum + Math.abs(d.deviationPercent), 0);

    return {
      summary: {
        portfolioValue,
        totalDeviation: Number(totalDeviation.toFixed(2)),
        buyCount,
        sellCount,
        holdCount,
      },
      suggestions,
    };
  }

  confirmAndCreateDrafts(portfolioId: number, dto: ConfirmRebalanceDto, user: CurrentUser): {
    created: TransactionRecord[];
    skipped: { suggestionId: number; reason: string }[];
  } {
    const { suggestions } = this.generateSuggestions(portfolioId, user);
    const holdings = this.holdingsService.listByPortfolio(portfolioId, user) as HoldingRecord[];

    const created: TransactionRecord[] = [];
    const skipped: { suggestionId: number; reason: string }[] = [];
    const suggestionMap = new Map(suggestions.map((s) => [s.id, s]));

    for (const item of dto.items) {
      if (!item.confirmed) {
        skipped.push({ suggestionId: item.suggestionId, reason: '用户未确认' });
        continue;
      }

      const suggestion = suggestionMap.get(item.suggestionId);
      if (!suggestion) {
        skipped.push({ suggestionId: item.suggestionId, reason: '建议不存在或已过期' });
        continue;
      }

      if (suggestion.action === 'HOLD' || suggestion.quantity <= 0) {
        skipped.push({ suggestionId: item.suggestionId, reason: '无需操作' });
        continue;
      }

      let holding = holdings.find((h) => h.symbol.toUpperCase() === suggestion.symbol.toUpperCase());
      const txType = suggestion.action === 'BUY' ? TransactionType.BUY : TransactionType.SELL;

      if (!holding && suggestion.action === 'BUY') {
        const { holdingsService } = this as any;
        holding = holdingsService.create(
          portfolioId,
          { symbol: suggestion.symbol, quantity: 0, avgCost: suggestion.price },
          user,
        );
      }

      if (!holding) {
        skipped.push({ suggestionId: item.suggestionId, reason: '持仓不存在，无法卖出' });
        continue;
      }

      if (suggestion.action === 'SELL' && suggestion.quantity > Number(holding.quantity)) {
        skipped.push({
          suggestionId: item.suggestionId,
          reason: `卖出数量 ${suggestion.quantity} 超过持仓 ${holding.quantity}`,
        });
        continue;
      }

      const transaction = this.transactionsService.create(
        holding.id,
        {
          type: txType,
          quantity: suggestion.quantity,
          price: suggestion.price,
          fee: 0,
          executedAt: new Date().toISOString(),
        },
        user,
      );

      created.push(transaction);
    }

    return { created, skipped };
  }
}
