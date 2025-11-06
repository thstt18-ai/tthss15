import { storage } from '../storage';

interface RiskLimits {
  maxSessionAmount: number;
  stopLoss: number;
  takeProfit: number;
}

interface RiskCheckResult {
  allowed: boolean;
  reason?: string;
  action?: 'stop' | 'continue';
}

export class ContractRiskManager {
  private static instance: ContractRiskManager;
  
  private constructor() {}
  
  static getInstance(): ContractRiskManager {
    if (!ContractRiskManager.instance) {
      ContractRiskManager.instance = new ContractRiskManager();
    }
    return ContractRiskManager.instance;
  }

  async getRiskLimits(userId: string = 'demo-user-1'): Promise<RiskLimits> {
    const config = await storage.getBotConfig(userId);
    
    return {
      maxSessionAmount: parseFloat(config?.maxLoanUsd?.toString() || '500000'),
      stopLoss: -50,
      takeProfit: 100,
    };
  }

  async checkSessionRisk(
    userId: string,
    sessionId: number,
    currentPnl: number
  ): Promise<RiskCheckResult> {
    const limits = await this.getRiskLimits(userId);

    if (currentPnl <= limits.stopLoss) {
      console.warn(`⚠️ STOP-LOSS triggered: PnL ${currentPnl} USDT <= ${limits.stopLoss} USDT`);
      
      await storage.updateContractTradingSession(userId, sessionId, {
        status: 'STOPPED',
        finalProfit: currentPnl.toString(),
        completedAt: new Date(),
      });

      return {
        allowed: false,
        reason: `Stop-Loss triggered: PnL ${currentPnl} USDT (limit: ${limits.stopLoss} USDT)`,
        action: 'stop'
      };
    }

    if (currentPnl >= limits.takeProfit) {
      console.log(`✅ TAKE-PROFIT triggered: PnL ${currentPnl} USDT >= ${limits.takeProfit} USDT`);
      
      await storage.updateContractTradingSession(userId, sessionId, {
        status: 'SUCCESS',
        finalProfit: currentPnl.toString(),
        completedAt: new Date(),
      });

      return {
        allowed: false,
        reason: `Take-Profit triggered: PnL ${currentPnl} USDT (limit: ${limits.takeProfit} USDT)`,
        action: 'stop'
      };
    }

    return {
      allowed: true,
      action: 'continue'
    };
  }

  async checkHealthFactor(healthFactor: number): Promise<RiskCheckResult> {
    const MIN_HEALTH_FACTOR = 1.1;

    if (healthFactor < MIN_HEALTH_FACTOR) {
      console.error(`❌ CRITICAL: Health Factor ${healthFactor} < ${MIN_HEALTH_FACTOR}`);
      
      return {
        allowed: false,
        reason: `Health Factor critical: ${healthFactor} < ${MIN_HEALTH_FACTOR}`,
        action: 'stop'
      };
    }

    return {
      allowed: true,
      action: 'continue'
    };
  }

  async checkSessionAmount(amount: number, userId: string = 'demo-user-1'): Promise<RiskCheckResult> {
    const limits = await this.getRiskLimits(userId);

    if (amount > limits.maxSessionAmount) {
      return {
        allowed: false,
        reason: `Session amount ${amount} USDT exceeds limit ${limits.maxSessionAmount} USDT`,
        action: 'stop'
      };
    }

    return {
      allowed: true,
      action: 'continue'
    };
  }

  getBrowserNotificationPayload(type: 'stop_loss' | 'take_profit' | 'health_factor', data: any) {
    const notifications = {
      stop_loss: {
        title: '🔴 Stop-Loss Triggered',
        body: `Trading stopped: PnL ${data.pnl} USDT`,
        icon: '/icons/stop-loss.png',
        badge: '/icons/badge.png',
        requireInteraction: true,
      },
      take_profit: {
        title: '🟢 Take-Profit Triggered',
        body: `Profit secured: +${data.pnl} USDT`,
        icon: '/icons/profit.png',
        badge: '/icons/badge.png',
        requireInteraction: false,
      },
      health_factor: {
        title: '⚠️ Health Factor Alert',
        body: `Health Factor: ${data.healthFactor} (Critical < 1.1)`,
        icon: '/icons/alert.png',
        badge: '/icons/badge.png',
        requireInteraction: true,
      }
    };

    return notifications[type];
  }
}

export const contractRiskManager = ContractRiskManager.getInstance();
