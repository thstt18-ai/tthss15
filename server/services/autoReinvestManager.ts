import { storage } from '../storage';
import { contractBalanceService } from './contractBalance';
import { ultraFastScanner } from './ultraFastScanner';

interface ReinvestJob {
  sessionId: number;
  userId: string;
  amount: number;
  routes: any[];
  nextRunAt: Date;
  enabled: boolean;
}

export class AutoReinvestManager {
  private static instance: AutoReinvestManager;
  private jobs: Map<number, NodeJS.Timeout> = new Map();
  private isRunning: boolean = false;

  private constructor() {}

  static getInstance(): AutoReinvestManager {
    if (!AutoReinvestManager.instance) {
      AutoReinvestManager.instance = new AutoReinvestManager();
    }
    return AutoReinvestManager.instance;
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      console.log('⚠️ Auto-reinvest manager already running');
      return;
    }

    this.isRunning = true;
    console.log('✅ Auto-reinvest manager started');

    setInterval(async () => {
      await this.checkAndRunReinvests();
    }, 60 * 1000);
  }

  async scheduleReinvest(sessionId: number, userId: string): Promise<void> {
    const session = await storage.getContractTradingSessionById(userId, sessionId);
    
    if (!session || !session.autoReinvest) {
      console.log(`⚠️ Session ${sessionId} does not have auto-reinvest enabled`);
      return;
    }

    if (session.status !== 'SUCCESS') {
      console.log(`⚠️ Session ${sessionId} status is ${session.status}, skipping reinvest`);
      return;
    }

    const nextRunAt = new Date(Date.now() + 30 * 60 * 1000);

    await storage.updateContractTradingSession(userId, sessionId, {
      nextReinvestAt: nextRunAt,
    });

    console.log(`📅 Scheduled reinvest for session ${sessionId} at ${nextRunAt.toISOString()}`);
  }

  async executeReinvest(sessionId: number, userId: string): Promise<void> {
    const session = await storage.getContractTradingSessionById(userId, sessionId);
    
    if (!session) {
      console.error(`❌ Session ${sessionId} not found`);
      return;
    }

    const balanceData = await contractBalanceService.getContractBalance(userId);
    const healthFactor = parseFloat(session.healthFactor?.toString() || '1.5');
    
    if (healthFactor < 1.05) {
      console.error(`❌ Cannot reinvest: Health Factor ${healthFactor} < 1.05`);
      await storage.updateContractTradingSession(userId, sessionId, {
        autoReinvest: false,
        nextReinvestAt: null,
      });
      return;
    }

    const previousPnl = parseFloat(session.finalProfit?.toString() || session.currentPnlUsdt?.toString() || '0');
    if (previousPnl < 0) {
      console.error(`❌ Cannot reinvest: Previous PnL ${previousPnl} < 0`);
      await storage.updateContractTradingSession(userId, sessionId, {
        autoReinvest: false,
        nextReinvestAt: null,
      });
      return;
    }

    const amount = parseFloat(session.amount);
    
    console.log(`🔄 Executing auto-reinvest for session ${sessionId} with amount ${amount} USDT`);

    const scannedRoutes = await ultraFastScanner.scanRoutes(amount);

    if (scannedRoutes.length === 0) {
      console.warn(`⚠️ No profitable routes found for reinvest`);
      await this.scheduleReinvest(sessionId, userId);
      return;
    }

    const totalExpectedProfit = scannedRoutes.reduce((sum, r) => sum + parseFloat(r.expectedProfit), 0);

    const nextRunAt = new Date(Date.now() + 30 * 60 * 1000);

    const newSession = await storage.createContractTradingSession(userId, {
      amount: amount.toString(),
      contractBalance: balanceData.balance.toString(),
      expectedProfit: totalExpectedProfit.toString(),
      status: 'PENDING',
      autoReinvest: true,
      nextReinvestAt: nextRunAt,
    });

    for (const route of scannedRoutes.slice(0, 3)) {
      await storage.createContractRoute(userId, {
        sessionId: newSession.id,
        tokenIn: route.tokenIn,
        tokenOut: route.tokenOut,
        dexPath: route.dexPath,
        expectedProfit: route.expectedProfit,
        profitPercent: route.profitPercent,
        gasCostEstimate: route.gasCostEstimate,
        routeData: route.routeData,
        selected: true,
        executed: false,
      });
    }

    console.log(`✅ Auto-reinvest completed: created new session ${newSession.id} with next run at ${nextRunAt.toISOString()}`);

    await storage.updateContractTradingSession(userId, sessionId, {
      autoReinvest: false,
      nextReinvestAt: null,
    });
  }

  private async checkAndRunReinvests(): Promise<void> {
    try {
      const sessions = await storage.getContractTradingSessions('demo-user-1', 100);
      const now = new Date();

      for (const session of sessions) {
        if (!session.autoReinvest || !session.nextReinvestAt) {
          continue;
        }

        const nextRunAt = new Date(session.nextReinvestAt);
        if (nextRunAt <= now) {
          console.log(`🔄 Auto-reinvest triggered for session ${session.id}`);
          await this.executeReinvest(session.id, session.userId);
        }
      }
    } catch (error: any) {
      console.error('❌ Error in checkAndRunReinvests:', error.message);
    }
  }

  async cancelReinvest(sessionId: number, userId: string): Promise<void> {
    await storage.updateContractTradingSession(userId, sessionId, {
      autoReinvest: false,
      nextReinvestAt: null,
    });

    console.log(`⛔ Auto-reinvest cancelled for session ${sessionId}`);
  }

  stop(): void {
    this.jobs.forEach((timeout) => clearTimeout(timeout));
    this.jobs.clear();
    this.isRunning = false;
    console.log('⛔ Auto-reinvest manager stopped');
  }
}

export const autoReinvestManager = AutoReinvestManager.getInstance();
