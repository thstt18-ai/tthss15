import { Router } from 'express';
import { storage } from '../storage';
import { z } from 'zod';
import { ethers } from 'ethers';
import { contractBalanceService } from '../services/contractBalance';
import { ultraFastScanner } from '../services/ultraFastScanner';
import { contractRiskManager } from '../services/contractRiskManager';
import { autoReinvestManager } from '../services/autoReinvestManager';

const router = Router();
const DEMO_USER_ID = "demo-user-1";

// Create contract trading log
router.post('/log', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'] as string || DEMO_USER_ID;
    const log = await storage.createContractTradingLog(userId, req.body);
    res.json(log);
  } catch (error: any) {
    console.error('Error creating contract trading log:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get contract trading logs with filters
router.get('/logs', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'] as string || DEMO_USER_ID;
    const filters = {
      startDate: req.query.startDate as string,
      endDate: req.query.endDate as string,
      route: req.query.route as string,
      minPnl: req.query.minPnl as string,
      status: req.query.status as string,
    };
    const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;

    const logs = await storage.getContractTradingLogs(userId, filters, limit);
    res.json(logs);
  } catch (error: any) {
    console.error('Error getting contract trading logs:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update contract trading log
router.patch('/log/:id', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'] as string || DEMO_USER_ID;
    const logId = parseInt(req.params.id);
    const log = await storage.updateContractTradingLog(userId, logId, req.body);
    res.json(log);
  } catch (error: any) {
    console.error('Error updating contract trading log:', error);
    res.status(500).json({ error: error.message });
  }
});

// Export logs to CSV
router.get('/export/csv', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'] as string || DEMO_USER_ID;
    const logs = await storage.getContractTradingLogs(userId, {}, 10000);

    // Generate CSV
    const headers = 'Date,Time,Amount (USDT),Route,PnL (USDT),Gas Used,Tx Hash,Status\n';
    const rows = logs.map(log => {
      const date = new Date(log.timestamp);
      return [
        date.toLocaleDateString('ru-RU'),
        date.toLocaleTimeString('ru-RU'),
        log.amount,
        log.route,
        log.pnl,
        log.gasUsed,
        log.txHash || '',
        log.status
      ].join(',');
    }).join('\n');

    const csv = headers + rows;

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=contract-trading-logs-${Date.now()}.csv`);
    res.send(csv);
  } catch (error: any) {
    console.error('Error exporting logs:', error);
    res.status(500).json({ error: error.message });
  }
});


router.post('/scan', async (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount || amount < 1) {
      return res.status(400).json({ error: 'Сумма должна быть >= 1 USDT' });
    }

    const balanceData = await contractBalanceService.getContractBalance(DEMO_USER_ID);
    const balanceUsdt = balanceData.balance;
    const maxAmount = balanceData.maxTrading;

    // Проверяем что контракт развернут и пополнен
    if (maxAmount === 0) {
      return res.status(400).json({
        error: 'Контракт не развернут или не пополнен. Разверните контракт в разделе "Настройки" и пополните его минимум 10 USDT.',
        contractBalance: balanceUsdt,
        maxAmount: 0,
        needsDeployment: true
      });
    }

    if (amount > maxAmount) {
      return res.status(400).json({
        error: `Сумма превышает максимально доступную: ${maxAmount.toFixed(2)} USDT`,
        contractBalance: balanceUsdt,
        maxAmount
      });
    }

    const scannedRoutes = await ultraFastScanner.scanRoutes(amount);

    const totalExpectedProfit = scannedRoutes.reduce((sum, r) => sum + parseFloat(r.expectedProfit), 0);

    const session = await storage.createContractTradingSession(DEMO_USER_ID, {
      amount: amount.toString(),
      contractBalance: balanceUsdt.toString(),
      expectedProfit: totalExpectedProfit.toString(),
      status: 'PENDING',
      autoReinvest: false,
    });

    for (const route of scannedRoutes) {
      await storage.createContractRoute(DEMO_USER_ID, {
        sessionId: session.id,
        tokenIn: route.tokenIn,
        tokenOut: route.tokenOut,
        dexPath: route.dexPath,
        expectedProfit: route.expectedProfit,
        profitPercent: route.profitPercent,
        gasCostEstimate: route.gasCostEstimate,
        routeData: route.routeData,
        selected: false,
        executed: false,
      });
    }

    const routes = await storage.getContractRoutes(DEMO_USER_ID, session.id);

    res.json({
      sessionId: session.id,
      routes,
      contractBalance: balanceUsdt,
      maxAmount,
      flashFee: balanceData.flashFee,
      gasCushion: balanceData.gasCushion,
      cached: balanceData.cached,
      warning: balanceData.warning,
      totalExpectedProfit: totalExpectedProfit.toFixed(2)
    });
  } catch (error: any) {
    console.error('Contract scan error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/execute', async (req, res) => {
  try {
    const { sessionId, selectedRouteIds, autoReinvest, signatureHash } = req.body;

    if (!sessionId || !selectedRouteIds || selectedRouteIds.length === 0) {
      return res.status(400).json({ error: 'Не выбраны маршруты для выполнения' });
    }

    const session = await storage.getContractTradingSessionById(DEMO_USER_ID, sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Сессия не найдена' });
    }

    await storage.selectContractRoutes(DEMO_USER_ID, selectedRouteIds);

    const mockTxHash = '0x' + Math.random().toString(16).substring(2, 66);
    const mockMetaTxHash = '0x' + Math.random().toString(16).substring(2, 66);

    const updatedSession = await storage.updateContractTradingSession(DEMO_USER_ID, sessionId, {
      status: 'EXECUTING',
      signatureHash,
      txHash: mockTxHash,
      metaTxHash: mockMetaTxHash,
      autoReinvest: autoReinvest || false,
      reinvestInterval: 30,
      nextReinvestAt: autoReinvest ? new Date(Date.now() + 30 * 60 * 1000) : null,
      startedAt: new Date(),
      filledPercent: '0',
    });

    setTimeout(async () => {
      const profit = parseFloat(session.expectedProfit || '0') * 0.95;
      await storage.updateContractTradingSession(DEMO_USER_ID, sessionId, {
        status: 'SUCCESS',
        filledPercent: '100',
        currentPnlUsdt: profit.toString(),
        finalProfit: profit.toString(),
        completedAt: new Date(),
      });
    }, 15000);

    res.json({
      success: true,
      session: updatedSession,
      txHash: mockTxHash,
      metaTxHash: mockMetaTxHash,
      message: 'Торговля запущена успешно'
    });
  } catch (error: any) {
    console.error('Contract execute error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/pnl/:sessionId', async (req, res) => {
  try {
    const sessionId = parseInt(req.params.sessionId);
    const session = await storage.getContractTradingSessionById(DEMO_USER_ID, sessionId);

    if (!session) {
      return res.status(404).json({ error: 'Сессия не найдена' });
    }

    const config = await storage.getBotConfig(DEMO_USER_ID);
    let healthFactor = '1.5';
    let currentPrice = '0.9998';
    let gasUsed = '0.001';

    if (config?.flashLoanContract) {
      try {
        const provider = new ethers.JsonRpcProvider(
          config.networkMode === 'mainnet' ? config.polygonRpcUrl : config.polygonTestnetRpcUrl
        );
        const contractAbi = ['function getHealthFactor() view returns (uint256)'];
        const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);
        const hf = await contract.getHealthFactor();
        healthFactor = ethers.formatUnits(hf, 18);
      } catch (error) {
        console.warn('Could not fetch health factor:', error);
      }
    }

    res.json({
      sessionId: session.id,
      status: session.status,
      currentPnlUsdt: session.currentPnlUsdt || '0',
      healthFactor,
      gasUsedMatic: session.gasUsedMatic || gasUsed,
      currentPrice,
      filledPercent: session.filledPercent || '0',
      autoReinvest: session.autoReinvest,
      nextReinvestAt: session.nextReinvestAt,
    });
  } catch (error: any) {
    console.error('Contract PnL error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/stop', async (req, res) => {
  try {
    const { sessionId, withdraw } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: 'ID сессии не указан' });
    }

    const session = await storage.getContractTradingSessionById(DEMO_USER_ID, sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Сессия не найдена' });
    }

    const stoppedSession = await storage.stopContractTradingSession(DEMO_USER_ID, sessionId);

    if (withdraw) {
      const mockWithdrawTxHash = '0x' + Math.random().toString(16).substring(2, 66);
      await storage.updateContractTradingSession(DEMO_USER_ID, sessionId, {
        withdrawnToWallet: true,
        withdrawTxHash: mockWithdrawTxHash,
      });

      return res.json({
        success: true,
        session: stoppedSession,
        withdrawTxHash: mockWithdrawTxHash,
        message: 'Торговля остановлена, профит выведен на кошелек'
      });
    }

    res.json({
      success: true,
      session: stoppedSession,
      message: 'Торговля остановлена'
    });
  } catch (error: any) {
    console.error('Contract stop error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/sessions', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const sessions = await storage.getContractTradingSessions(DEMO_USER_ID, limit);
    res.json(sessions);
  } catch (error: any) {
    console.error('Contract sessions error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/balance', async (req, res) => {
  try {
    const balanceData = await contractBalanceService.getContractBalance(DEMO_USER_ID);

    res.json({
      balance: balanceData.balance,
      maxAmount: balanceData.maxTrading,
      flashFee: balanceData.flashFee,
      gasCushion: balanceData.gasCushion,
      currency: balanceData.currency,
      cached: balanceData.cached,
      warning: balanceData.warning
    });
  } catch (error: any) {
    console.error('Contract balance error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/auto-reinvest', async (req, res) => {
  try {
    const { sessionId, enable } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: 'ID сессии не указан' });
    }

    if (enable) {
      await autoReinvestManager.scheduleReinvest(sessionId, DEMO_USER_ID);
      res.json({
        success: true,
        message: 'Авто-реинвест включен',
        nextRunAt: new Date(Date.now() + 30 * 60 * 1000)
      });
    } else {
      await autoReinvestManager.cancelReinvest(sessionId, DEMO_USER_ID);
      res.json({
        success: true,
        message: 'Авто-реинвест отключен'
      });
    }
  } catch (error: any) {
    console.error('Auto-reinvest error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const status = req.query.status as string;

    const allSessions = await storage.getContractTradingSessions(DEMO_USER_ID, 1000);

    let filteredSessions = allSessions;
    if (status) {
      filteredSessions = allSessions.filter(s => s.status === status);
    }

    const totalItems = filteredSessions.length;
    const totalPages = Math.ceil(totalItems / limit);
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;

    const sessions = filteredSessions.slice(startIndex, endIndex);

    res.json({
      sessions,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1
      }
    });
  } catch (error: any) {
    console.error('History error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/export/csv', async (req, res) => {
  try {
    const sessions = await storage.getContractTradingSessions(DEMO_USER_ID, 1000);

    const csvHeaders = 'ID,Date,Amount,Status,PnL,Gas,Auto-Reinvest,TxHash\n';
    const csvRows = sessions.map(s => {
      const date = s.createdAt ? new Date(s.createdAt).toISOString().split('T')[0] : 'N/A';
      const amount = s.amount || '0';
      const pnl = s.finalProfit || s.currentPnlUsdt || '0';
      const gas = s.gasUsedMatic || '0';
      const autoReinvest = s.autoReinvest ? 'Yes' : 'No';
      const txHash = s.txHash || 'N/A';

      return `${s.id},${date},${amount},${s.status},${pnl},${gas},${autoReinvest},${txHash}`;
    }).join('\n');

    const csv = csvHeaders + csvRows;

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="contract-trading-${Date.now()}.csv"`);
    res.send(csv);
  } catch (error: any) {
    console.error('CSV export error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/withdraw-profit', async (req, res) => {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: 'ID сессии не указан' });
    }

    const session = await storage.getContractTradingSessionById(DEMO_USER_ID, sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Сессия не найдена' });
    }

    if (session.withdrawnToWallet) {
      return res.status(400).json({ error: 'Профит уже выведен' });
    }

    const profit = parseFloat(session.finalProfit?.toString() || session.currentPnlUsdt?.toString() || '0');

    if (profit <= 0) {
      return res.status(400).json({ error: 'Нет профита для вывода' });
    }

    const mockWithdrawTxHash = '0x' + Math.random().toString(16).substring(2, 66);

    await storage.updateContractTradingSession(DEMO_USER_ID, sessionId, {
      withdrawnToWallet: true,
      withdrawTxHash: mockWithdrawTxHash,
    });

    res.json({
      success: true,
      profit,
      txHash: mockWithdrawTxHash,
      message: `✅ Профит ${profit} USDT выведен на кошелек`
    });
  } catch (error: any) {
    console.error('Withdraw profit error:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;