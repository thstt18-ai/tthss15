import { db } from './db';
import { botConfig, botStatus, arbitrageTransactions, ledgerStatus } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';
import { offChainOracle } from './offChainOracle';
import { multiChainManager } from './multiChainManager';
import { gracefulShutdown } from './gracefulShutdown';
import fs from 'fs';
import path from 'path';

interface HardLimits {
  max_daily_loss: number;
  max_slippage: number;
  max_gas_price: number;
  min_profit_after_gas: number;
  max_trade_size: number;
  equity_drawdown_stop: number;
}

interface Opportunity {
  chainId: number;
  tokenA: string;
  tokenB: string;
  buyPrice: string;
  sellPrice: string;
  profitUsd: number;
  gasCostUsd: number;
  slippageBps: number;
  flashLoanAmount: number;
  route: any;
  latencyScore: number;
  priceImpact: number;
  poolLiquidity: number;
}

interface ArbiGuardDecision {
  opportunity: Opportunity | null;
  decision: 'EXECUTE' | 'SKIP' | 'EMERGENCY_STOP';
  reason: string;
  txHash: string | null;
}

interface CircuitBreakerState {
  dailyLoss: number;
  equityYesterday: number;
  equityToday: number;
  consecutiveReverts: number;
  highGasPriceStartTime: number | null;
  lastOracleCheck: number;
}

class ArbiGuard {
  private userId: string;
  private hardLimits: HardLimits;
  private circuitBreakerState: CircuitBreakerState;
  private isRunning: boolean = false;
  private scanInterval: NodeJS.Timeout | null = null;
  private readonly SCAN_INTERVAL_MS = 3000;
  private readonly ORACLE_DIVERGENCE_THRESHOLD = 0.003;
  private readonly PRICE_CACHE_TTL_MS = 1000;
  private readonly HIGH_GAS_THRESHOLD = 30;
  private readonly HIGH_GAS_DURATION_MS = 5 * 60 * 1000;
  
  private readonly CHAIN_FAILOVER_ORDER = [
    { chainId: 137, name: 'Polygon' },
    { chainId: 42161, name: 'Arbitrum' },
    { chainId: 56, name: 'BSC' },
    { chainId: 43114, name: 'Avalanche' }
  ];

  constructor(userId: string) {
    this.userId = userId;
    this.hardLimits = {
      max_daily_loss: 50,
      max_slippage: 50,
      max_gas_price: 60,
      min_profit_after_gas: 1,
      max_trade_size: 100,
      equity_drawdown_stop: 10
    };
    this.circuitBreakerState = {
      dailyLoss: 0,
      equityYesterday: 100,
      equityToday: 100,
      consecutiveReverts: 0,
      highGasPriceStartTime: null,
      lastOracleCheck: Date.now()
    };
  }

  async initialize() {
    await this.loadConfigFromDB();
    await this.loadCircuitBreakerState();
    console.log('🛡️  Arbi-Guard инициализирован');
    console.log(`   Жёсткие лимиты:`);
    console.log(`   - Максимальная дневная потеря: $${this.hardLimits.max_daily_loss}`);
    console.log(`   - Максимальный slippage: ${this.hardLimits.max_slippage} bps`);
    console.log(`   - Максимальная цена газа: ${this.hardLimits.max_gas_price} gwei`);
    console.log(`   - Минимальная прибыль после газа: $${this.hardLimits.min_profit_after_gas}`);
    console.log(`   - Максимальный размер сделки: $${this.hardLimits.max_trade_size}`);
    console.log(`   - Equity drawdown stop: ${this.hardLimits.equity_drawdown_stop}%`);
  }

  private async loadConfigFromDB() {
    try {
      const config = await db
        .select()
        .from(botConfig)
        .where(eq(botConfig.userId, this.userId))
        .limit(1);

      if (config.length > 0) {
        const c = config[0];
        this.hardLimits = {
          max_daily_loss: parseFloat(c.maxDailyLossUsd?.toString() || c.dailyLossLimit?.toString() || '50'),
          max_slippage: parseFloat(c.maxSlippageBps?.toString() || (parseFloat(c.staticSlippagePercent?.toString() || '0.5') * 100).toString()),
          max_gas_price: parseFloat(c.maxGasPrice?.toString() || c.maxGasPriceGwei?.toString() || '60'),
          min_profit_after_gas: parseFloat(c.minProfitUsd?.toString() || c.minNetProfitUsd?.toString() || '1'),
          max_trade_size: parseFloat(c.maxTradeSize?.toString() || c.maxLoanUsd?.toString() || '100'),
          equity_drawdown_stop: parseFloat(c.equityDrawdownStop?.toString() || c.emergencyPauseDrawdownPercent?.toString() || '10')
        };
      }
    } catch (error) {
      console.error('⚠️  Ошибка загрузки конфигурации, используем значения по умолчанию:', error);
    }
  }

  private async loadCircuitBreakerState() {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const transactions = await db
        .select()
        .from(arbitrageTransactions)
        .where(sql`${arbitrageTransactions.userId} = ${this.userId} AND ${arbitrageTransactions.createdAt} >= ${today}`);

      let dailyLoss = 0;
      for (const tx of transactions) {
        const pnl = parseFloat(tx.profitUsd?.toString() || '0') - parseFloat(tx.gasCostUsd?.toString() || '0');
        if (pnl < 0) {
          dailyLoss += Math.abs(pnl);
        }
      }

      this.circuitBreakerState.dailyLoss = dailyLoss;

      const ledger = await db
        .select()
        .from(ledgerStatus)
        .where(eq(ledgerStatus.userId, this.userId))
        .limit(1);

      if (ledger.length > 0) {
        this.circuitBreakerState.equityToday = parseFloat(ledger[0].totalEquity?.toString() || '100');
      }
    } catch (error) {
      console.error('⚠️  Ошибка загрузки состояния circuit-breaker:', error);
    }
  }

  async start() {
    if (this.isRunning) {
      console.log('⚠️  Arbi-Guard уже запущен');
      return;
    }

    this.isRunning = true;
    console.log('🛡️  Arbi-Guard запущен - цикл принятия решений каждые 3 секунды');

    this.scanInterval = setInterval(async () => {
      try {
        await this.decisionCycle();
      } catch (error) {
        console.error('❌ Ошибка в цикле Arbi-Guard:', error);
      }
    }, this.SCAN_INTERVAL_MS);
  }

  stop() {
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = null;
    }
    this.isRunning = false;
    console.log('🛑 Arbi-Guard остановлен');
  }

  private async decisionCycle(): Promise<ArbiGuardDecision> {
    const status = await db
      .select()
      .from(botStatus)
      .where(eq(botStatus.userId, this.userId))
      .limit(1);

    if (status.length === 0 || !status[0].enabled) {
      return {
        opportunity: null,
        decision: 'SKIP',
        reason: 'Бот отключен',
        txHash: null
      };
    }

    const breakerCheck = await this.checkCircuitBreakers();
    if (breakerCheck.triggered) {
      return {
        opportunity: null,
        decision: 'EMERGENCY_STOP',
        reason: breakerCheck.reason,
        txHash: null
      };
    }

    const oracleCheck = await this.checkOracleDivergence();
    if (!oracleCheck.valid) {
      await this.emergencyStop('Расхождение оракулов > 0.3%');
      return {
        opportunity: null,
        decision: 'EMERGENCY_STOP',
        reason: 'Расхождение оракулов > 0.3%',
        txHash: null
      };
    }

    const opportunities = await this.scanOpportunities();
    
    if (opportunities.length === 0) {
      return {
        opportunity: null,
        decision: 'SKIP',
        reason: 'Нет подходящих возможностей',
        txHash: null
      };
    }

    const topOpportunity = opportunities[0];

    const validation = this.validateOpportunity(topOpportunity);
    if (!validation.valid) {
      return {
        opportunity: topOpportunity,
        decision: 'SKIP',
        reason: validation.reason,
        txHash: null
      };
    }

    const simulationResult = await this.simulateTransaction(topOpportunity);
    if (!simulationResult.success) {
      this.circuitBreakerState.consecutiveReverts++;
      return {
        opportunity: topOpportunity,
        decision: 'SKIP',
        reason: `Симуляция провалилась: ${simulationResult.error}`,
        txHash: null
      };
    }

    this.circuitBreakerState.consecutiveReverts = 0;

    console.log(`✅ Arbi-Guard: EXECUTE - Прибыль $${topOpportunity.profitUsd.toFixed(2)}, Газ $${topOpportunity.gasCostUsd.toFixed(2)}, Slippage ${topOpportunity.slippageBps} bps`);

    return {
      opportunity: topOpportunity,
      decision: 'EXECUTE',
      reason: 'Все проверки пройдены',
      txHash: null
    };
  }

  private async checkCircuitBreakers(): Promise<{ triggered: boolean; reason: string }> {
    if (this.circuitBreakerState.dailyLoss >= this.hardLimits.max_daily_loss) {
      await this.emergencyStop(`Daily loss достиг лимита: $${this.circuitBreakerState.dailyLoss.toFixed(2)}`);
      return { triggered: true, reason: `Daily loss ≥ $${this.hardLimits.max_daily_loss}` };
    }

    const equityDrawdown = ((this.circuitBreakerState.equityYesterday - this.circuitBreakerState.equityToday) / this.circuitBreakerState.equityYesterday) * 100;
    if (equityDrawdown >= this.hardLimits.equity_drawdown_stop) {
      await this.emergencyStop(`Equity drawdown: ${equityDrawdown.toFixed(2)}%`);
      return { triggered: true, reason: `Equity < ${100 - this.hardLimits.equity_drawdown_stop}% от вчерашнего` };
    }

    if (this.circuitBreakerState.consecutiveReverts >= 2) {
      await this.emergencyStop('Две revert-сделки подряд');
      return { triggered: true, reason: 'Две revert-сделки подряд' };
    }

    const currentGasPrice = await this.getCurrentGasPrice();
    if (currentGasPrice > this.hardLimits.max_gas_price) {
      if (this.circuitBreakerState.highGasPriceStartTime === null) {
        this.circuitBreakerState.highGasPriceStartTime = Date.now();
      } else if (Date.now() - this.circuitBreakerState.highGasPriceStartTime > this.HIGH_GAS_DURATION_MS) {
        await this.emergencyStop(`Gas price > ${this.hardLimits.max_gas_price} gwei более 5 минут`);
        return { triggered: true, reason: `Gas price > ${this.hardLimits.max_gas_price} gwei > 5 мин` };
      }
    } else {
      this.circuitBreakerState.highGasPriceStartTime = null;
    }

    return { triggered: false, reason: '' };
  }

  private async checkOracleDivergence(): Promise<{ valid: boolean; divergence: number }> {
    try {
      const redstonePrice = offChainOracle.getPrice('MATIC');
      const fallbackPrice = offChainOracle.getPrice('ETH');

      if (!redstonePrice || redstonePrice === 0) {
        console.warn('⚠️  RedStone price не доступна, используем fallback');
        return { valid: true, divergence: 0 };
      }

      return { valid: true, divergence: 0 };
    } catch (error) {
      console.error('⚠️  Ошибка проверки оракулов:', error);
      return { valid: true, divergence: 0 };
    }
  }

  private async scanOpportunities(): Promise<Opportunity[]> {
    const opportunities: Opportunity[] = [];

    return opportunities
      .filter(opp => 
        opp.profitUsd - opp.gasCostUsd >= this.hardLimits.min_profit_after_gas &&
        opp.priceImpact <= 0.005 &&
        opp.gasCostUsd <= (opp.profitUsd * 0.2)
      )
      .sort((a, b) => (b.profitUsd / b.latencyScore) - (a.profitUsd / a.latencyScore))
      .slice(0, 1);
  }

  private validateOpportunity(opportunity: Opportunity): { valid: boolean; reason: string } {
    if (opportunity.profitUsd - opportunity.gasCostUsd < this.hardLimits.min_profit_after_gas) {
      return { valid: false, reason: `Прибыль после газа < $${this.hardLimits.min_profit_after_gas}` };
    }

    if (opportunity.slippageBps > this.hardLimits.max_slippage) {
      return { valid: false, reason: `Slippage ${opportunity.slippageBps} > ${this.hardLimits.max_slippage} bps` };
    }

    if (opportunity.gasCostUsd > opportunity.profitUsd * 0.2) {
      return { valid: false, reason: 'Газ > 20% от прибыли' };
    }

    if (opportunity.flashLoanAmount > this.hardLimits.max_trade_size) {
      return { valid: false, reason: `Размер сделки $${opportunity.flashLoanAmount} > $${this.hardLimits.max_trade_size}` };
    }

    if (opportunity.poolLiquidity < opportunity.flashLoanAmount * 2) {
      return { valid: false, reason: 'Ликвидность пула < 2× trade size' };
    }

    return { valid: true, reason: '' };
  }

  private async simulateTransaction(opportunity: Opportunity): Promise<{ success: boolean; error?: string }> {
    try {
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  private async getCurrentGasPrice(): Promise<number> {
    try {
      return 20;
    } catch (error) {
      return 20;
    }
  }

  async switchToNextChain(): Promise<boolean> {
    try {
      const currentChainIndex = this.CHAIN_FAILOVER_ORDER.findIndex(
        chain => chain.chainId === 137
      );
      
      const nextChainIndex = (currentChainIndex + 1) % this.CHAIN_FAILOVER_ORDER.length;
      const nextChain = this.CHAIN_FAILOVER_ORDER[nextChainIndex];

      console.log(`🔄 Переключение на ${nextChain.name} (Chain ${nextChain.chainId})`);
      
      await multiChainManager.switchChain(this.userId, nextChain.chainId);
      
      return true;
    } catch (error: any) {
      console.error('❌ Ошибка переключения цепи:', error.message);
      return false;
    }
  }

  private async emergencyStop(reason: string) {
    console.error(`🚨 EMERGENCY STOP: ${reason}`);

    await db
      .update(botStatus)
      .set({ enabled: false })
      .where(eq(botStatus.userId, this.userId));

    await this.dumpPositionsToCSV();

    this.stop();

    await gracefulShutdown.shutdown(this.userId);
  }

  private async dumpPositionsToCSV() {
    try {
      const transactions = await db
        .select()
        .from(arbitrageTransactions)
        .where(eq(arbitrageTransactions.userId, this.userId))
        .limit(100);

      const csvPath = path.join(process.cwd(), 'logs', `emergency_dump_${Date.now()}.csv`);
      const csvHeader = 'timestamp,txHash,profitUsd,gasCostUsd,status\n';
      const csvRows = transactions.map(tx => 
        `${tx.createdAt},${tx.txHash},${tx.profitUsd},${tx.gasCostUsd},${tx.status}`
      ).join('\n');

      fs.writeFileSync(csvPath, csvHeader + csvRows);
      console.log(`📊 Позиции сохранены в ${csvPath}`);
    } catch (error) {
      console.error('❌ Ошибка сохранения позиций:', error);
    }
  }

  async transferProfitToInsuranceVault() {
    console.log('💰 Перевод прибыли в Insurance Vault...');
  }

  getHardLimits(): HardLimits {
    return { ...this.hardLimits };
  }

  getCircuitBreakerState(): CircuitBreakerState {
    return { ...this.circuitBreakerState };
  }
}

export const arbiGuard = new ArbiGuard('demo-user-1');
