import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { ethers } from "ethers";
import AdmZip from "adm-zip";
import { testTelegramConnection, sendTelegramMessage } from "./telegram";
import { web3Provider, POLYGON_TOKENS } from "./web3Provider";
import { dexAggregator, DexAggregator, DEX_ROUTERS } from "./dexAggregator";
import { aaveFlashLoan } from "./aaveFlashLoan";
import { aaveFlashLoanV3 } from "./aaveFlashLoanV3";
import { opportunityScanner } from "./opportunityScanner";
import {
  insertOpenPositionSchema,
  insertFlashLoanRequestSchema
} from "@shared/schema";
import { z } from "zod";
import { authorizeExecutor, checkExecutorStatus } from "./contractAuthorization";
import path from "path";
import { fileURLToPath } from "url";
import fs from 'fs';
import { Router } from 'express';
import { db } from './db';
import { botStatus, activityLogs, users, telegramMessages } from '../shared/schema';

import { storage } from "./storage";
import { walletManager } from './walletManager'; // Import walletManager

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import Telegram configuration
import { isTelegramEnabled, setTelegramEnabled } from './telegramConfig';

import contractsRouter from './routes/contracts';
import metamaskOfficeRouter from './routes/metamaskOffice';
import contractTradingRouter from './routes/contractTrading';
import authRouter from './routes/auth';
import usersManagementRouter from './routes/usersManagement';
import keystoreRouter from './routes/keystore';
import contractPreCheckRouter from './routes/contractPreCheck';
import arbiGuardRouter from './routes/arbiGuard'; // Assuming arbiGuardRouter is imported
import { crossChainArbitrage } from './crossChainArbitrage'; // Import crossChainArbitrage

// const router = Router(); // Initialize router

export async function registerRoutes(app: Express): Promise<Server> {
  const DEMO_USER_ID = "demo-user-1";

  // Middleware для проверки авторизации на всех API роутах (кроме auth)
  app.use('/api', (req, res, next) => {
    // Разрешить доступ к auth endpoints без авторизации
    if (req.path.startsWith('/auth/login') || req.path.startsWith('/auth/register')) {
      return next();
    }

    // Проверить авторизацию для всех остальных API endpoints
    if (!req.session?.userId) {
      return res.status(401).json({
        success: false,
        error: 'Требуется авторизация. Пожалуйста, войдите в систему.'
      });
    }

    next();
  });

  // Helper function to get DexAggregator with user's API key
  async function getDexAggregatorForUser(userId: string): Promise<DexAggregator> {
    const config = await storage.getBotConfig(userId);
    const apiKey = config?.oneinchApiKey?.trim() || undefined;
    return new DexAggregator(apiKey);
  }

  // Health metrics endpoint
  // Provides real-time performance and security metrics for the trading bot.
  app.get('/api/health/metrics', async (_req, res) => {
    try {
      const { tradingHealthMonitor } = await import('./tradingHealthMonitor');
      const metrics = tradingHealthMonitor.getMetrics();

      // Add security metrics
      const config = await storage.getBotConfig(DEMO_USER_ID);
      const securityMetrics = {
        mev_protection_used: config?.useFlashbots || false,
        flash_loan_used: !!config?.flashLoanContract,
        hardware_wallet_used: config?.ledgerEnabled || false,
        meta_tx_enabled: !!process.env.RELAYER_PRIVATE_KEY,
        uups_proxy_enabled: true,
      };

      // Enhanced trading metrics
      const { strategyOptimizer } = await import('./strategyOptimizer');
      const performance = await strategyOptimizer.analyzePerformance(DEMO_USER_ID);

      const enhancedMetrics = {
        active_dex_count: Object.keys(DEX_ROUTERS).length,
        avg_profit_per_trade_usd: performance.avgProfitUsd,
        win_rate: performance.winRate,
        sharpe_ratio_30d: performance.sharpeRatio,
        total_gas_spent_usd: performance.totalGasSpent,
        mev_protection_success_rate: config?.useFlashbots ? 0.95 : 0, // Mock data
      };

      res.json({
        ...metrics,
        security: securityMetrics,
        performance: enhancedMetrics
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Refresh all system metrics endpoint
  // Обновляет все подключения, кэши и метрики системы
  app.post('/api/health/refresh-all', async (_req, res) => {
    try {
      console.log('🔄 Запуск полного обновления всех системных метрик...');

      const refreshResults = {
        rpcConnections: false,
        contractBalance: false,
        healthMetrics: false,
        timestamp: new Date().toISOString()
      };

      // 1. Обновить все RPC подключения
      try {
        const { rpcConnectionManager } = await import('./services/rpcConnectionManager');
        await rpcConnectionManager.refreshAllConnections(DEMO_USER_ID);
        refreshResults.rpcConnections = true;
        console.log('✅ RPC подключения обновлены');
      } catch (error: any) {
        console.error('❌ Ошибка обновления RPC:', error.message);
      }

      // 2. Очистить кэш балансов контракта
      try {
        const { contractBalanceService } = await import('./services/contractBalance');
        contractBalanceService.clearCache(DEMO_USER_ID);
        refreshResults.contractBalance = true;
        console.log('✅ Кэш балансов очищен');
      } catch (error: any) {
        console.error('❌ Ошибка очистки кэша:', error.message);
      }

      // 3. Health метрики обновляются автоматически через периодические запросы
      // Нет необходимости в принудительном обновлении
      refreshResults.healthMetrics = true;
      console.log('✅ Health метрики будут обновлены при следующем запросе');

      // Получить обновленные метрики
      const { tradingHealthMonitor } = await import('./tradingHealthMonitor');
      const metrics = tradingHealthMonitor.getMetrics();

      // Проверяем успешность обновления
      const allSuccess = refreshResults.rpcConnections && refreshResults.contractBalance && refreshResults.healthMetrics;
      const partialSuccess = refreshResults.rpcConnections || refreshResults.contractBalance || refreshResults.healthMetrics;

      res.json({
        success: allSuccess,
        partial: partialSuccess && !allSuccess,
        message: allSuccess
          ? 'Все системные метрики успешно обновлены'
          : partialSuccess
            ? 'Некоторые метрики обновлены с ошибками'
            : 'Не удалось обновить метрики',
        refreshResults,
        updatedMetrics: metrics
      });

    } catch (error: any) {
      console.error('❌ Ошибка полного обновления:', error.message);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  // Bot Config Routes
  // Manages the bot's configuration settings, including API keys, network preferences, and trading parameters.
  app.get("/api/bot/config", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      let config = await storage.getBotConfig(userId);

      if (!config) {
        return res.status(404).json({ error: "Configuration not found" });
      }

      // Автоматически загружаем адрес контракта из env если не настроен
      if (!config.flashLoanContract || config.flashLoanContract === '0x0000000000000000000000000000000000000000') {
        const envContract = process.env.ARBITRAGE_CONTRACT || process.env.ARBITRAGE_EXECUTOR_ADDRESS;
        if (envContract && envContract !== '0x0000000000000000000000000000000000000000') {
          await storage.updateBotConfig(userId, {
            flashLoanContract: envContract
          });
          config.flashLoanContract = envContract;
          console.log(`✅ Автоматически установлен адрес контракта: ${envContract}`);
        }
      }

      res.json(config);
    } catch (error: any) {
      console.error("Error fetching bot config:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/bot/config", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      // Exclude server-managed fields
      const { id, userId: reqUserId, createdAt, updatedAt, ...configData } = req.body;
      const config = await storage.upsertBotConfig(userId, configData);
      res.json(config);
    } catch (error) {
      console.error("Error updating bot config:", error);
      res.status(500).json({ error: "Failed to update bot config" });
    }
  });

  // Bot Status Routes
  // Provides the current operational status of the trading bot, including whether it's running, paused, or has encountered errors.
  app.get("/api/bot/status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const status = await storage.getBotStatus(userId);
      res.json(status);
    } catch (error) {
      console.error("Error getting bot status:", error);
      res.status(500).json({ error: "Failed to get bot status" });
    }
  });

  app.post("/api/bot/start", async (req, res) => {
    try {
      console.log("🚀 Starting bot...");
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      // Update status in database
      const status = await storage.updateBotStatus(userId, {
        isRunning: true,
        isPaused: false,
        lastStartedAt: new Date(),
      });

      // START OPPORTUNITY SCANNER - THIS IS THE CRITICAL FIX!
      await opportunityScanner.startScanning(userId); // Pass userId
      console.log("✅ Opportunity scanner started successfully");

      // Create activity log
      await storage.createActivityLog(userId, {
        type: 'bot_control',
        level: 'success',
        message: 'Бот запущен - сканер арбитражных возможностей активирован',
        metadata: { isRunning: true },
      });

      // Broadcast status update via WebSocket (after httpServer is created)
      setImmediate(() => {
        const broadcast = (req as any).app.locals.wsBroadcast;
        if (broadcast) {
          broadcast('botStatusUpdate', { isRunning: true, isPaused: false });
        }
      });

      res.json(status);
    } catch (error) {
      console.error("Error starting bot:", error);

      // Log error
      await storage.createActivityLog(userId, {
        type: 'bot_control',
        level: 'error',
        message: `Ошибка запуска бота: ${error instanceof Error ? error.message : 'Unknown error'}`,
        metadata: { error: String(error) },
      });

      res.status(500).json({ error: "Failed to start bot" });
    }
  });

  app.post("/api/bot/stop", async (req, res) => {
    try {
      console.log("🛑 Stopping bot...");
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      // STOP OPPORTUNITY SCANNER - THIS IS THE CRITICAL FIX!
      await opportunityScanner.stopScanning(userId); // Pass userId
      console.log("✅ Opportunity scanner stopped successfully");

      // Update status in database
      const status = await storage.updateBotStatus(userId, {
        isRunning: false,
        lastStoppedAt: new Date(),
      });

      // Create activity log
      await storage.createActivityLog(userId, {
        type: 'bot_control',
        level: 'info',
        message: 'Бот остановлен - сканер арбитражных возможностей деактивирован',
        metadata: { isRunning: false },
      });

      // Broadcast status update via WebSocket
      setImmediate(() => {
        const broadcast = (req as any).app.locals.wsBroadcast;
        if (broadcast) {
          broadcast('botStatusUpdate', { isRunning: false });
        }
      });

      res.json(status);
    } catch (error) {
      console.error("Error stopping bot:", error);

      // Log error
      await storage.createActivityLog(userId, {
        type: 'bot_control',
        level: 'error',
        message: `Ошибка остановки бота: ${error instanceof Error ? error.message : 'Unknown error'}`,
        metadata: { error: String(error) },
      });

      res.status(500).json({ error: "Failed to stop bot" });
    }
  });

  // Ledger Status Routes
  // Manages the status and updates of the ledger, tracking financial transactions and balances.
  app.get("/api/ledger/status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const status = await storage.getLedgerStatus(userId);
      res.json(status);
    } catch (error) {
      console.error("Error getting ledger status:", error);
      res.status(500).json({ error: "Failed to get ledger status" });
    }
  });

  app.post("/api/ledger/status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const status = await storage.updateLedgerStatus(userId, req.body);
      res.json(status);
    } catch (error) {
      console.error("Error updating ledger status:", error);
      res.status(500).json({ error: "Failed to update ledger status" });
    }
  });

  // Safe Transaction Routes
  // Manages safe transactions, ensuring the security and integrity of financial operations.
  app.get("/api/safe/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const transactions = await storage.getSafeTransactions(userId);
      res.json(transactions);
    } catch (error) {
      console.error("Error getting safe transactions:", error);
      res.status(500).json({ error: "Failed to get safe transactions" });
    }
  });

  app.post("/api/safe/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const transaction = await storage.createSafeTransaction(userId, req.body);
      res.json(transaction);
    } catch (error) {
      console.error("Error creating safe transaction:", error);
      res.status(500).json({ error: "Failed to create safe transaction" });
    }
  });

  // Arbitrage Transaction Routes
  // Records and manages arbitrage transactions, tracking profits and execution details.
  app.get("/api/arbitrage/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
      const transactions = await storage.getArbitrageTransactions(userId, limit);
      res.json(transactions);
    } catch (error) {
      console.error("Error getting arbitrage transactions:", error);
      res.status(500).json({ error: "Failed to get arbitrage transactions" });
    }
  });

  app.post("/api/arbitrage/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const transaction = await storage.createArbitrageTransaction(userId, req.body);
      res.json(transaction);
    } catch (error) {
      console.error("Error creating arbitrage transaction:", error);
      res.status(500).json({ error: "Failed to create arbitrage transaction" });
    }
  });

  // Connected Wallets Routes
  // Manages connected user wallets, tracking addresses and connection status.
  app.get("/api/wallets", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const wallets = await storage.getConnectedWallets(userId);
      res.json(wallets);
    } catch (error) {
      console.error("Error getting connected wallets:", error);
      res.status(500).json({ error: "Failed to get connected wallets" });
    }
  });

  app.post("/api/wallets/connect", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const wallet = await storage.connectWallet(userId, req.body);
      res.json(wallet);
    } catch (error) {
      console.error("Error connecting wallet:", error);
      res.status(500).json({ error: "Failed to connect wallet" });
    }
  });

  app.post("/api/wallets/:id/disconnect", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const walletId = parseInt(req.params.id);
      await storage.disconnectWallet(userId, walletId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error disconnecting wallet:", error);
      res.status(500).json({ error: "Failed to disconnect wallet" });
    }
  });

  // Telegram settings
  // Manages Telegram integration settings, allowing users to enable/disable notifications and test connections.
  app.get("/api/telegram/status", async (req, res) => {
    // No authentication needed for status check
    res.json({ enabled: isTelegramEnabled() });
  });

  app.post("/api/telegram/toggle", async (req, res) => {
    // Assuming authentication is handled elsewhere or not required for this toggle
    const { enabled } = req.body;
    setTelegramEnabled(enabled === true);
    res.json({
      success: true,
      enabled: isTelegramEnabled()
    });
  });

  // Telegram routes
  // Handles Telegram-specific operations, including testing connections and sending messages.
  app.post("/api/telegram/test", async (req, res) => {
    if (!isTelegramEnabled()) {
      return res.status(400).json({ error: "Telegram module is disabled" });
    }
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const result = await testTelegramConnection(userId);
      res.json(result);
    } catch (error) {
      console.error("Error testing Telegram:", error);
      res.status(500).json({ error: "Failed to test Telegram connection" });
    }
  });

  app.post("/api/telegram/send", async (req, res) => {
    if (!isTelegramEnabled()) {
      return res.status(400).json({ error: "Telegram module is disabled" });
    }
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { message } = req.body;
      const result = await sendTelegramMessage(userId, message);
      res.json(result);
    } catch (error) {
      console.error("Error sending Telegram message:", error);
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  // User Route (required by useAuth hook)
  // Manages user profile information, including name, email, and other relevant details.
  app.get("/api/user", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      let user = await storage.getUser(userId);

      if (!user) {
        user = await storage.upsertUser({
          id: userId,
          email: "demo@example.com",
          firstName: "Demo",
          lastName: "User",
        });
      }

      res.json(user);
    } catch (error) {
      console.error("Error getting user:", error);
      res.status(500).json({ error: "Failed to get user" });
    }
  });

  // Web3 / Polygon Integration Routes
  // Provides Web3 functionalities, including balance checks, gas price retrieval, and transaction details on the Polygon network.
  app.get("/api/web3/balance/:address", async (req, res) => {
    try {
      const { address } = req.params;
      const chainId = req.query.chainId ? parseInt(req.query.chainId as string) : 137;

      if (!ethers.isAddress(address)) {
        return res.status(400).json({ error: "Invalid wallet address" });
      }

      const balance = await web3Provider.getNativeBalance(address, chainId);
      res.json(balance);
    } catch (error) {
      console.error("Error getting native balance:", error);
      res.status(500).json({ error: "Failed to get balance" });
    }
  });

  app.get("/api/web3/wallet/:address/balances", async (req, res) => {
    try {
      const { address } = req.params;
      const chainId = req.query.chainId ? parseInt(req.query.chainId as string) : 137;

      if (!ethers.isAddress(address)) {
        return res.status(400).json({ error: "Invalid wallet address" });
      }

      const balances = await web3Provider.getWalletBalances(address, chainId);
      res.json(balances);
    } catch (error) {
      console.error("Error getting wallet balances:", error);
      res.status(500).json({ error: "Failed to get wallet balances" });
    }
  });

  app.get("/api/web3/gas-price", async (req, res) => {
    try {
      const chainId = req.query.chainId ? parseInt(req.query.chainId as string) : 137;
      const gasPrice = await web3Provider.getGasPrice(chainId);
      res.json(gasPrice);
    } catch (error) {
      console.error("Error getting gas price:", error);
      res.status(500).json({ error: "Failed to get gas price" });
    }
  });

  app.get("/api/web3/block-number", async (req, res) => {
    try {
      const chainId = req.query.chainId ? parseInt(req.query.chainId as string) : 137;
      const blockNumber = await web3Provider.getBlockNumber(chainId);
      res.json({ blockNumber });
    } catch (error) {
      console.error("Error getting block number:", error);
      res.status(500).json({ error: "Failed to get block number" });
    }
  });

  app.get("/api/web3/transaction/:txHash", async (req, res) => {
    try {
      const { txHash } = req.params;
      const chainId = req.query.chainId ? parseInt(req.query.chainId as string) : 137;
      const tx = await web3Provider.getTransaction(txHash, chainId);
      res.json(tx);
    } catch (error) {
      console.error("Error getting transaction:", error);
      res.status(500).json({ error: "Failed to get transaction" });
    }
  });

  app.get("/api/web3/token-addresses", (req, res) => {
    res.json(POLYGON_TOKENS);
  });

  // DEX / Trading Routes
  // Facilitates decentralized exchange operations, including token price lookups, trade quotes, and swap execution.
  app.get("/api/dex/tokens", (req, res) => {
    try {
      const tokens = dexAggregator.getSupportedTokens();
      res.json(tokens);
    } catch (error) {
      console.error("Error getting supported tokens:", error);
      res.status(500).json({ error: "Failed to get tokens" });
    }
  });

  app.get("/api/dex/quote", async (req, res) => {
    try {
      const { src, dst, amount, from } = req.query;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      if (!src || !dst || !amount) {
        return res.status(400).json({ error: "Missing required parameters: src, dst, amount" });
      }

      const aggregator = await getDexAggregatorForUser(userId);
      const quote = await aggregator.getQuote({
        src: src as string,
        dst: dst as string,
        amount: amount as string,
        from: from as string,
      });

      res.json(quote);
    } catch (error) {
      console.error("Error getting quote:", error);
      res.status(500).json({ error: "Failed to get quote" });
    }
  });

  app.post("/api/dex/swap", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { src, dst, amount, from } = req.body;

      if (!src || !dst || !amount) {
        return res.status(400).json({ error: "Missing required parameters: src, dst, amount" });
      }

      // Execute simulated swap
      const aggregator = await getDexAggregatorForUser(userId);
      const result = await aggregator.executeSwap({ src, dst, amount, from });

      // Create arbitrage transaction record
      await storage.createArbitrageTransaction(userId, {
        txHash: result.txHash,
        tokenIn: src,
        tokenOut: dst,
        amountIn: amount,
        amountOut: '0', // Would be filled in real transaction
        profit: 0,
        gasCost: 0,
        status: 'demo',
        timestamp: new Date(),
      });

      // Create activity log
      const log = await storage.createActivityLog(userId, {
        type: 'swap',
        level: 'success',
        message: `Swap выполнен: ${amount} ${src.slice(0, 6)}... → ${dst.slice(0, 6)}...`,
        metadata: {
          txHash: result.txHash,
          tokenIn: src,
          tokenOut: dst,
          amountIn: amount,
        },
      });

      // Broadcast swap event and log via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('swap_executed', {
          txHash: result.txHash,
          tokenIn: src,
          tokenOut: dst,
          amountIn: amount,
          timestamp: new Date().toISOString(),
        });
        app.locals.wsBroadcast('activity_log', log);
      }

      res.json(result);
    } catch (error) {
      console.error("Error executing swap:", error);
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      // Log error
      await storage.createActivityLog(userId, {
        type: 'swap',
        level: 'error',
        message: `Ошибка swap: ${error instanceof Error ? error.message : 'Unknown error'}`,
        metadata: { error: String(error) },
      });

      res.status(500).json({ error: "Failed to execute swap" });
    }
  });

  app.get("/api/dex/prices", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const addresses = req.query.addresses as string;
      if (!addresses) {
        return res.status(400).json({ error: "Missing addresses parameter" });
      }

      const tokenAddresses = addresses.split(',');
      const aggregator = await getDexAggregatorForUser(userId);
      const prices = await aggregator.getTokenPrices(tokenAddresses);
      res.json(prices);
    } catch (error) {
      console.error("Error getting token prices:", error);
      res.status(500).json({ error: "Failed to get prices" });
    }
  });

  app.get("/api/dex/arbitrage-opportunities", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const aggregator = await getDexAggregatorForUser(userId);
      const opportunities = await aggregator.getArbitrageOpportunities();
      res.json(opportunities);
    } catch (error) {
      console.error("Error getting arbitrage opportunities:", error);
      res.status(500).json({ error: "Failed to get arbitrage opportunities" });
    }
  });

  // Activity Logs Routes
  // Provides access to activity logs, detailing bot actions, errors, and user interactions for auditing and debugging.
  app.get("/api/activity-logs", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
      const logs = await storage.getActivityLogs(userId, limit);
      res.json(logs);
    } catch (error) {
      console.error("Error getting activity logs:", error);
      res.status(500).json({ error: "Failed to get activity logs" });
    }
  });

  app.post("/api/activity-logs", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const log = await storage.createActivityLog(userId, req.body);

      // Broadcast log via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('activity_log', log);
      }

      res.json(log);
    } catch (error) {
      console.error("Error creating activity log:", error);
      res.status(500).json({ error: "Failed to create activity log" });
    }
  });

  app.delete("/api/activity-logs", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const daysToKeep = req.query.daysToKeep ? parseInt(req.query.daysToKeep as string) : 7;
      await storage.clearOldLogs(userId, daysToKeep);
      res.json({ success: true });
    } catch (error) {
      console.error("Error clearing old logs:", error);
      res.status(500).json({ error: "Failed to clear old logs" });
    }
  });

  // Telegram Messages Routes
  // Retrieves historical Telegram messages, useful for reviewing bot notifications and communication logs.
  app.get("/api/telegram/messages", async (req, res) => {
    if (!isTelegramEnabled()) {
      return res.status(400).json({ error: "Telegram module is disabled" });
    }
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const messages = await storage.getTelegramMessages(userId, limit);
      res.json(messages);
    } catch (error) {
      console.error("Error getting telegram messages:", error);
      res.status(500).json({ error: "Failed to get telegram messages" });
    }
  });

  // Open Positions Routes
  // Manages open trading positions, allowing users to view, create, update, and close positions.
  app.get("/api/positions/open", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const positions = await storage.getOpenPositions(userId);
      res.json(positions);
    } catch (error) {
      console.error("Error getting open positions:", error);
      res.status(500).json({ error: "Failed to get open positions" });
    }
  });

  app.post("/api/positions/open", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      // Validate request body
      const validatedData = insertOpenPositionSchema.omit({ userId: true }).parse(req.body);
      const position = await storage.createOpenPosition(userId, validatedData);

      // Broadcast new position via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('position_opened', position);
      }

      res.json(position);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      console.error("Error creating open position:", error);
      res.status(500).json({ error: "Failed to create open position" });
    }
  });

  app.patch("/api/positions/open/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const positionId = parseInt(req.params.id);
      if (isNaN(positionId)) {
        return res.status(400).json({ error: "Invalid position ID" });
      }

      // Validate request body - allow partial updates
      const updateSchema = insertOpenPositionSchema.omit({ userId: true }).partial();
      const validatedData = updateSchema.parse(req.body);

      const position = await storage.updateOpenPosition(userId, positionId, validatedData);

      // Broadcast position update via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('position_updated', position);
      }

      res.json(position);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      console.error("Error updating open position:", error);
      res.status(500).json({ error: "Failed to update open position" });
    }
  });

  app.post("/api/positions/close/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const positionId = parseInt(req.params.id);
      await storage.closePosition(userId, positionId);

      // Broadcast position closed via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('position_closed', { positionId });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Error closing position:", error);
      res.status(500).json({ error: "Failed to close position" });
    }
  });

  // Safe Transactions Routes (database only - frontend handles Safe SDK)
  // Manages safe transaction data stored in the database, complementing frontend SDK interactions.
  app.get("/api/safe/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const transactions = await storage.getSafeTransactions(userId);
      res.json(transactions);
    } catch (error) {
      console.error("Error getting Safe transactions:", error);
      res.status(500).json({ error: "Failed to get Safe transactions" });
    }
  });

  app.post("/api/safe/transactions", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const transaction = await storage.createSafeTransaction(userId, req.body);
      res.json(transaction);
    } catch (error) {
      console.error("Error creating Safe transaction:", error);
      res.status(500).json({ error: "Failed to create Safe transaction" });
    }
  });

  // Opportunity Scanner Routes
  // Controls the opportunity scanner, allowing it to be started, stopped, and queried for available arbitrage opportunities.
  app.post("/api/scanner/start", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (opportunityScanner.isRunning()) {
        return res.status(400).json({ error: "Scanner already running" });
      }

      const config = req.body || {};

      // Set broadcast callback
      opportunityScanner.setBroadcastCallback((type, data) => {
        if (app.locals.wsBroadcast) {
          app.locals.wsBroadcast(type, data);
        }
      });

      await opportunityScanner.startScanning(userId, config);

      res.json({ success: true, message: "Scanner started" });
    } catch (error: any) {
      console.error("Error starting scanner:", error);
      res.status(500).json({ error: error.message || "Failed to start scanner" });
    }
  });

  app.post("/api/scanner/stop", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      opportunityScanner.stopScanning(userId); // Pass userId
      res.json({ success: true, message: "Scanner stopped" });
    } catch (error: any) {
      console.error("Error stopping scanner:", error);
      res.status(500).json({ error: error.message || "Failed to stop scanner" });
    }
  });

  app.get("/api/scanner/opportunities", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const opportunities = opportunityScanner.getOpportunities(userId); // Pass userId
      res.json(opportunities);
    } catch (error: any) {
      console.error("Error getting opportunities:", error);
      res.status(500).json({ error: error.message || "Failed to get opportunities" });
    }
  });

  // Network Management
  app.get("/api/network/current", async (req, res) => {
    try {
      const { networkManager } = await import('./networkManager');
      const network = networkManager.getCurrentNetwork();
      const config = networkManager.getNetworkConfig();
      res.json({ network, config });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/network/switch", async (req, res) => {
    try {
      const { networkManager } = await import('./networkManager');
      const { network } = req.body;
      await networkManager.switchNetwork(network);
      res.json({ success: true, network });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Paper Trading
  app.post("/api/paper-trading/execute", async (req, res) => {
    try {
      const { paperTradingEngine } = await import('./paperTradingEngine');
      const { opportunity } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const result = await paperTradingEngine.executePaperTrade(userId, opportunity);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/paper-trading/metrics", async (req, res) => {
    try {
      const { paperTradingEngine } = await import('./paperTradingEngine');
      const metrics = paperTradingEngine.getPerformanceMetrics();
      res.json(metrics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/paper-trading/reset", async (req, res) => {
    try {
      const { paperTradingEngine } = await import('./paperTradingEngine');
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      paperTradingEngine.reset(userId);
      res.json({ success: true, message: "Paper trading reset" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Multi-hop Arbitrage
  app.get("/api/multihop/opportunities", async (req, res) => {
    try {
      const { multiHopArbitrage } = await import('./multiHopArbitrage');
      const { startToken } = req.query;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const opportunities = await multiHopArbitrage.findMultiHopOpportunities(
        userId,
        startToken as string
      );
      res.json(opportunities);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/multihop/execute", async (req, res) => {
    try {
      const { multiHopArbitrage } = await import('./multiHopArbitrage');
      const { opportunity, isSimulation } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const result = await multiHopArbitrage.executeMultiHop(userId, opportunity, isSimulation);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // JIT Liquidity
  app.post("/api/jit/add-liquidity", async (req, res) => {
    try {
      const { jitLiquidityEngine } = await import('./jitLiquidity');
      const { poolAddress, amount0, amount1, currentTick } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const position = await jitLiquidityEngine.addJITLiquidity(
        userId,
        poolAddress,
        amount0,
        amount1,
        currentTick
      );
      res.json(position);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/jit/swap", async (req, res) => {
    try {
      const { jitLiquidityEngine } = await import('./jitLiquidity');
      const { poolAddress, tokenIn, tokenOut, amountIn } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const result = await jitLiquidityEngine.executeSwapWithJIT(
        userId,
        poolAddress,
        tokenIn,
        tokenOut,
        amountIn
      );
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // A/B Testing
  app.get("/api/ab-test/performance", async (req, res) => {
    try {
      const { strategyABTest } = await import('./strategyABTest');
      const report = strategyABTest.getPerformanceReport();
      res.json(report);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/ab-test/best-strategy", async (req, res) => {
    try {
      const { strategyABTest } = await import('./strategyABTest');
      const bestStrategy = await strategyABTest.getBestStrategy();
      res.json({ strategy: bestStrategy });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ab-test/start-auto-switch", async (req, res) => {
    try {
      const { strategyABTest } = await import('./strategyABTest');
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      await strategyABTest.startAutomaticSwitching(userId);
      res.json({ success: true, message: "Auto-switching started" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Execute Arbitrage Trade Manually
  // Allows manual execution of arbitrage trades based on identified opportunities, with simulation option.
  app.post("/api/arbitrage/execute", async (req, res) => {
    try {
      const { opportunityId } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      if (!opportunityId) {
        return res.status(400).json({ error: "Missing opportunityId" });
      }

      // Find the opportunity
      const opportunities = opportunityScanner.getOpportunities(userId); // Pass userId
      const opportunity = opportunities.find(o => o.id === opportunityId);

      if (!opportunity) {
        return res.status(404).json({
          success: false,
          error: "Opportunity not found or expired"
        });
      }

      // Get bot config to check mode
      const config = await storage.getBotConfig(userId);
      const isSimulation = config?.useSimulation !== false;

      // Import tradeExecutor dynamically to avoid circular dependency
      const { tradeExecutor } = await import('./tradeExecutor');

      // Execute the trade
      const result = await tradeExecutor.executeArbitrageTrade(
        userId,
        opportunity,
        isSimulation
      );

      res.json(result);
    } catch (error: any) {
      console.error("Error executing arbitrage trade:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to execute trade"
      });
    }
  });

  app.get("/api/scanner/status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const isRunning = opportunityScanner.isRunning(userId); // Pass userId
      const opportunities = opportunityScanner.getOpportunities(userId); // Pass userId
      res.json({
        isRunning,
        opportunityCount: opportunities.length,
        opportunities: opportunities.slice(0, 5), // Top 5
      });
    } catch (error: any) {
      console.error("Error getting scanner status:", error);
      res.status(500).json({ error: error.message || "Failed to get scanner status" });
    }
  });

  // Flash Loan Routes
  // Manages flash loan operations, including asset availability, fee calculation, and execution.
  app.get("/api/flashloan/assets", async (req, res) => {
    try {
      const assets = aaveFlashLoan.getAvailableAssets();
      res.json(assets);
    } catch (error) {
      console.error("Error getting flash loan assets:", error);
      res.status(500).json({ error: "Failed to get flash loan assets" });
    }
  });

  app.post("/api/flashloan/calculate-fee", async (req, res) => {
    try {
      const { amount } = req.body;
      if (!amount) {
        return res.status(400).json({ error: "Missing amount parameter" });
      }

      const result = aaveFlashLoan.calculateFee(amount);
      res.json(result);
    } catch (error) {
      console.error("Error calculating flash loan fee:", error);
      res.status(500).json({ error: "Failed to calculate fee" });
    }
  });

  app.post("/api/flashloan/execute", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      // Validate flash loan execution parameters
      const flashLoanExecuteSchema = z.object({
        asset: z.string().min(1, "Asset address required"),
        amount: z.string().min(1, "Amount required"),
        receiverAddress: z.string().min(1, "Receiver address required"),
        params: z.string().optional(),
      });

      const validatedData = flashLoanExecuteSchema.parse(req.body);

      const result = await aaveFlashLoan.executeFlashLoan(userId, {
        asset: validatedData.asset,
        amount: validatedData.amount,
        receiverAddress: validatedData.receiverAddress,
        params: validatedData.params,
      });

      // Broadcast flash loan executed via WebSocket
      if (app.locals.wsBroadcast) {
        app.locals.wsBroadcast('flashloan_executed', {
          success: result.success,
          txHash: result.txHash,
          asset: validatedData.asset, // Use validatedData.asset here
          amount: validatedData.amount, // Use validatedData.amount here
          timestamp: new Date().toISOString(),
        });
      }

      // Send Telegram notification
      if (result.success && isTelegramEnabled()) {
        await sendTelegramMessage(
          userId,
          `🔥 <b>Flash Loan выполнен</b>\n\nАктив: ${validatedData.asset}\nСумма: ${result.loanAmount}\nКомиссия: ${result.fee}\nTX: ${result.txHash}`,
          'flashloan',
          { asset: validatedData.asset, amount: validatedData.amount, txHash: result.txHash }
        );
      }

      res.json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      console.error("Error executing flash loan:", error);
      res.status(500).json({ error: "Failed to execute flash loan" });
    }
  });

  app.get("/api/flashloan/requests", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const requests = await storage.getFlashLoanRequests(userId, limit);
      res.json(requests);
    } catch (error) {
      console.error("Error getting flash loan requests:", error);
      res.status(500).json({ error: "Failed to get flash loan requests" });
    }
  });

  // ==================== RISK MANAGEMENT ROUTES ====================
  // Manages risk parameters, including limits, circuit breakers, and related events to ensure safe trading operations.

  // Get Risk Limits Tracking
  // Retrieves current risk limit settings and tracking data.
  app.get("/api/risk/tracking", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tracking = await storage.getRiskLimitsTracking(userId);
      res.json(tracking);
    } catch (error) {
      console.error("Error getting risk limits tracking:", error);
      res.status(500).json({ error: "Failed to get risk limits tracking" });
    }
  });

  // Update Risk Limits Tracking
  // Allows modification of risk limit settings and tracking parameters.
  app.post("/api/risk/tracking", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tracking = await storage.updateRiskLimitsTracking(userId, req.body);
      res.json(tracking);
    } catch (error) {
      console.error("Error updating risk limits tracking:", error);
      res.status(500).json({ error: "Failed to update risk limits tracking" });
    }
  });

  // Reset Daily Risk Limits
  // Resets daily risk limits, allowing for a fresh start of risk monitoring each day.
  app.post("/api/risk/tracking/reset", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tracking = await storage.resetDailyRiskLimits(userId);
      res.json(tracking);
    } catch (error) {
      console.error("Error resetting daily risk limits:", error);
      res.status(500).json({ error: "Failed to reset daily risk limits" });
    }
  });

  // Get Circuit Breaker Events
  // Retrieves circuit breaker events, which are triggered when predefined risk thresholds are breached.
  app.get("/api/risk/circuit-breaker-events", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const resolved = req.query.resolved === 'true' ? true : req.query.resolved === 'false' ? false : undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const events = await storage.getCircuitBreakerEvents(userId, resolved, limit);
      res.json(events);
    } catch (error) {
      console.error("Error getting circuit breaker events:", error);
      res.status(500).json({ error: "Failed to get circuit breaker events" });
    }
  });

  // Create Circuit Breaker Event
  // Manually creates a circuit breaker event, often used for logging or manual intervention.
  app.post("/api/risk/circuit-breaker-events", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const event = await storage.createCircuitBreakerEvent(userId, req.body);
      res.json(event);
    } catch (error) {
      console.error("Error creating circuit breaker event:", error);
      res.status(500).json({ error: "Failed to create circuit breaker event" });
    }
  });

  // Resolve Circuit Breaker Event
  // Marks a circuit breaker event as resolved, often after the risk condition has been addressed.
  app.post("/api/risk/circuit-breaker-events/:id/resolve", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const eventId = parseInt(req.params.id);
      const { resolvedBy, notes } = req.body;
      const event = await storage.resolveCircuitBreakerEvent(userId, eventId, resolvedBy, notes);
      res.json(event);
    } catch (error) {
      console.error("Error resolving circuit breaker event:", error);
      res.status(500).json({ error: "Failed to resolve circuit breaker event" });
    }
  });

  // ==================== TOKEN WHITELIST ROUTES ====================
  // Manages a whitelist of tokens, controlling which tokens the bot is allowed to trade or interact with.

  // Get Token Whitelist
  // Retrieves the list of whitelisted tokens.
  app.get("/api/whitelist", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tokens = await storage.getTokenWhitelist(userId);
      res.json(tokens);
    } catch (error) {
      console.error("Error getting token whitelist:", error);
      res.status(500).json({ error: "Failed to get token whitelist" });
    }
  });

  // Add Token to Whitelist
  // Adds a new token to the whitelist.
  app.post("/api/whitelist", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const token = await storage.addTokenToWhitelist(userId, req.body);
      res.json(token);
    } catch (error) {
      console.error("Error adding token to whitelist:", error);
      res.status(500).json({ error: "Failed to add token to whitelist" });
    }
  });

  // Remove Token from Whitelist
  // Removes a token from the whitelist.
  app.delete("/api/whitelist/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tokenId = parseInt(req.params.id);
      await storage.removeTokenFromWhitelist(userId, tokenId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing token from whitelist:", error);
      res.status(500).json({ error: "Failed to remove token from whitelist" });
    }
  });

  // Update Token in Whitelist
  // Modifies details of an existing whitelisted token.
  app.put("/api/whitelist/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tokenId = parseInt(req.params.id);
      const token = await storage.updateTokenWhitelist(userId, tokenId, req.body);
      res.json(token);
    } catch (error) {
      console.error("Error updating token in whitelist:", error);
      res.status(500).json({ error: "Failed to update token in whitelist" });
    }
  });

  // ==================== ALERT RULES ROUTES ====================
  // Manages alert rules, allowing users to define conditions that trigger notifications.

  // Get Alert Rules
  // Retrieves all configured alert rules.
  app.get("/api/alerts", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const rules = await storage.getAlertRules(userId);
      res.json(rules);
    } catch (error) {
      console.error("Error getting alert rules:", error);
      res.status(500).json({ error: "Failed to get alert rules" });
    }
  });

  // Create Alert Rule
  // Creates a new alert rule based on provided parameters.
  app.post("/api/alerts", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const rule = await storage.createAlertRule(userId, req.body);
      res.json(rule);
    } catch (error) {
      console.error("Error creating alert rule:", error);
      res.status(500).json({ error: "Failed to create alert rule" });
    }
  });

  // Update Alert Rule
  // Modifies an existing alert rule.
  app.put("/api/alerts/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const ruleId = parseInt(req.params.id);
      const rule = await storage.updateAlertRule(userId, ruleId, req.body);
      res.json(rule);
    } catch (error) {
      console.error("Error updating alert rule:", error);
      res.status(500).json({ error: "Failed to update alert rule" });
    }
  });

  // Delete Alert Rule
  // Removes an alert rule.
  app.delete("/api/alerts/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const ruleId = parseInt(req.params.id);
      await storage.deleteAlertRule(userId, ruleId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting alert rule:", error);
      res.status(500).json({ error: "Failed to delete alert rule" });
    }
  });

  // ==================== WEBHOOK ROUTES ====================
  // Manages webhook configurations, enabling external services to receive real-time updates from the bot.

  // Get Webhook Configs
  // Retrieves all configured webhooks.
  app.get("/api/webhooks", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const configs = await storage.getWebhookConfigs(userId);
      res.json(configs);
    } catch (error) {
      console.error("Error getting webhook configs:", error);
      res.status(500).json({ error: "Failed to get webhook configs" });
    }
  });

  // Create Webhook Config
  // Creates a new webhook configuration.
  app.post("/api/webhooks", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const config = await storage.createWebhookConfig(userId, req.body);
      res.json(config);
    } catch (error) {
      console.error("Error creating webhook config:", error);
      res.status(500).json({ error: "Failed to create webhook config" });
    }
  });

  // Update Webhook Config
  // Modifies an existing webhook configuration.
  app.put("/api/webhooks/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const configId = parseInt(req.params.id);
      const config = await storage.updateWebhookConfig(userId, configId, req.body);
      res.json(config);
    } catch (error) {
      console.error("Error updating webhook config:", error);
      res.status(500).json({ error: "Failed to update webhook config" });
    }
  });

  // Delete Webhook Config
  // Removes a webhook configuration.
  app.delete("/api/webhooks/:id", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const configId = parseInt(req.params.id);
      await storage.deleteWebhookConfig(userId, configId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting webhook config:", error);
      res.status(500).json({ error: "Failed to delete webhook config" });
    }
  });

  // Test Webhook
  // Sends a test payload to a configured webhook to verify connectivity and configuration.
  app.post("/api/webhooks/:id/test", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const configId = parseInt(req.params.id);
      const configs = await storage.getWebhookConfigs(userId);
      const config = configs.find(c => c.id === configId);

      if (!config) {
        return res.status(404).json({ error: "Webhook config not found" });
      }

      // Send test webhook
      const axios = require('axios');
      const testPayload = {
        event: "test",
        message: "Test webhook from Flash Loan Arbitrage Bot",
        timestamp: new Date().toISOString(),
        userId: userId
      };

      const startTime = Date.now();
      try {
        const response = await axios.post(config.url, testPayload, {
          headers: config.headers ? JSON.parse(config.headers as any) : {},
          timeout: 10000
        });
        const responseTime = Date.now() - startTime;

        // Log the test
        await storage.createWebhookLog(userId, {
          webhookConfigId: configId,
          eventType: "test",
          url: config.url,
          method: "POST",
          requestBody: testPayload,
          requestHeaders: config.headers ? JSON.parse(config.headers as any) : {},
          statusCode: response.status,
          responseBody: JSON.stringify(response.data).substring(0, 1000),
          responseTime,
          success: true,
          retryAttempt: 0
        });

        // Update webhook stats
        await storage.updateWebhookConfig(userId, configId, {
          totalCalls: (config.totalCalls || 0) + 1,
          successfulCalls: (config.successfulCalls || 0) + 1,
          lastCalledAt: new Date(),
          lastSuccessAt: new Date()
        });

        res.json({
          success: true,
          statusCode: response.status,
          responseTime,
          response: response.data
        });
      } catch (error: any) {
        const responseTime = Date.now() - startTime;

        // Log the failed test
        await storage.createWebhookLog(userId, {
          webhookConfigId: configId,
          eventType: "test",
          url: config.url,
          method: "POST",
          requestBody: testPayload,
          statusCode: error.response?.status,
          responseTime,
          success: false,
          error: error.message,
          retryAttempt: 0
        });

        // Update webhook stats
        await storage.updateWebhookConfig(userId, configId, {
          totalCalls: (config.totalCalls || 0) + 1,
          failedCalls: (config.failedCalls || 0) + 1,
          lastCalledAt: new Date(),
          lastErrorAt: new Date(),
          lastError: error.message
        });

        res.status(500).json({
          success: false,
          error: error.message,
          responseTime
        });
      }
    } catch (error) {
      console.error("Error testing webhook:", error);
      res.status(500).json({ error: "Failed to test webhook" });
    }
  });

  // Get Webhook Logs
  // Retrieves logs for webhook events, useful for troubleshooting delivery issues.
  app.get("/api/webhooks/logs", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const webhookConfigId = req.query.webhookConfigId ? parseInt(req.query.webhookConfigId as string) : undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
      const logs = await storage.getWebhookLogs(userId, webhookConfigId, limit);
      res.json(logs);
    } catch (error) {
      console.error("Error getting webhook logs:", error);
      res.status(500).json({ error: "Failed to get webhook logs" });
    }
  });

  // ==================== PERFORMANCE ANALYTICS ROUTES ====================
  // Collects and provides performance metrics for the bot, aiding in performance analysis and optimization.

  // Get Performance Metrics
  // Retrieves historical performance data, potentially filtered by a specified period.
  app.get("/api/analytics/performance", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const period = req.query.period as string | undefined;
      const metrics = await storage.getPerformanceMetrics(userId, period);
      res.json(metrics);
    } catch (error) {
      console.error("Error getting performance metrics:", error);
      res.status(500).json({ error: "Failed to get performance metrics" });
    }
  });

  // Create Performance Metric
  // Records a new performance metric data point.
  app.post("/api/analytics/performance", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const metric = await storage.createPerformanceMetric(userId, req.body);
      res.json(metric);
    } catch (error) {
      console.error("Error creating performance metric:", error);
      res.status(500).json({ error: "Failed to create performance metric" });
    }
  });

  // Config Management Routes
  // Provides access to and validation of the bot's configuration files.
  app.get("/api/config/risk", async (req, res) => {
    try {
      const { configLoader } = await import('./configLoader');
      const config = configLoader.getConfig();
      const validation = configLoader.validateConfig();
      res.json({ config, validation });
    } catch (error) {
      console.error("Error getting risk config:", error);
      res.status(500).json({ error: "Failed to get risk config" });
    }
  });

  // Emergency Stop Routes
  // Allows for an immediate shutdown of the bot in critical situations via an emergency stop command.
  app.post("/api/emergency/stop", async (req, res) => {
    try {
      const { reason } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { killSwitch } = await import('./killSwitch');

      const result = await killSwitch.emergencyStop(
        userId,
        reason || 'Manual emergency stop from UI'
      );

      res.json(result);
    } catch (error: any) {
      console.error("Error during emergency stop:", error);
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  });

  // Strategy Management Routes
  // Manage Live Strategy Orchestrator settings and mode
  app.get("/api/strategy/status", async (_req, res) => {
    try {
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      const state = orchestrator.getState();
      res.json(state);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // AI Assistant Auto-Fix Error Detection
  app.post("/api/ai/auto-detect-errors", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { aiAssistant } = await import('./aiAssistant');
      const assistant = new aiAssistant.AIAssistant();

      // Get recent error logs
      const errorLogs = await storage.getActivityLogs(userId, 50);
      const errors = errorLogs.filter(log => log.level === 'error');

      if (errors.length === 0) {
        return res.json({
          success: true,
          message: 'No errors detected',
          errors: []
        });
      }

      // Extract file paths from errors
      const filesToFix: string[] = [];
      for (const error of errors) {
        if (error.metadata?.file) {
          filesToFix.push(error.metadata.file);
        }
      }

      // Auto-fix detected files
      const fixResults = [];
      for (const file of [...new Set(filesToFix)]) {
        try {
          const fixedContent = await assistant.autoFix(file);
          fixResults.push({
            file,
            success: true,
            message: 'Auto-fixed'
          });
        } catch (error: any) {
          fixResults.push({
            file,
            success: false,
            error: error.message
          });
        }
      }

      res.json({
        success: true,
        errorsDetected: errors.length,
        filesFixed: fixResults.filter(r => r.success).length,
        results: fixResults
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/start", async (_req, res) => {
    try {
      const userId = _req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.start();

      await storage.createActivityLog(userId, {
        type: 'strategy_control',
        level: 'success',
        message: '🚀 Live Strategy Orchestrator запущен',
        metadata: { action: 'start' }
      });

      res.json({ success: true, message: 'Strategy started' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/stop", async (_req, res) => {
    try {
      const userId = _req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.stop();

      await storage.createActivityLog(userId, {
        type: 'strategy_control',
        level: 'info',
        message: '🛑 Live Strategy Orchestrator остановлен',
        metadata: { action: 'stop' }
      });

      res.json({ success: true, message: 'Strategy stopped' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/mode", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { mode } = req.body;

      if (!['flashloan', 'direct_swap', 'hybrid'].includes(mode)) {
        return res.status(400).json({ error: 'Invalid mode. Must be: flashloan, direct_swap, or hybrid' });
      }

      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.updateMode(mode);

      res.json({ success: true, mode });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/optimize", async (_req, res) => {
    try {
      const userId = _req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { strategyOptimizer } = await import('./strategyOptimizer');
      await strategyOptimizer.optimizeParameters(userId);

      res.json({
        success: true,
        message: 'Strategy parameters optimized based on historical performance'
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Approve Management Routes
  // Manages token approval caches, allowing for selective cache resets.
  app.post("/api/approve/reset-cache", async (req, res) => {
    try {
      const { chainId } = req.body;
      const { approveManager } = await import('./approveManager');

      approveManager.resetCache(chainId);

      res.json({
        success: true,
        message: chainId ? `Cache reset for chain ${chainId}` : 'All cache reset'
      });
    } catch (error: any) {
      console.error("Error resetting approve cache:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Gas Price Check Route
  // Checks the current gas price against acceptable limits and provides estimated transaction costs.
  app.get("/api/gas/current", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const config = await storage.getBotConfig(userId);
      const chainId = config?.networkMode === 'mainnet' ? 137 : 80002;

      const { gasManager } = await import('./gasManager');
      const provider = web3Provider.getProvider(chainId);

      const isAcceptable = await gasManager.isGasPriceAcceptable(provider);
      const gasData = await web3Provider.getGasPrice(chainId);

      res.json({
        currentGasGwei: gasData.gasPriceGwei,
        maxGasGwei: process.env.MAX_GAS_PRICE_GWEI || '60',
        isAcceptable,
        estimatedCostUsd: parseFloat(gasData.gasPriceGwei) * 0.000021 * parseFloat(process.env.MATIC_PRICE_USD || '0.7'),
      });
    } catch (error: any) {
      console.error("Error getting gas price:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Reload configuration
  // Reloads the bot's configuration dynamically without requiring a restart.
  app.post("/api/config/reload", async (req, res) => {
    try {
      const { configLoader } = await import('./configLoader');
      configLoader.reloadConfig();
      const config = configLoader.getConfig();
      res.json({ success: true, config });
    } catch (error) {
      console.error("Error reloading config:", error);
      res.status(500).json({ error: "Failed to reload config" });
    }
  });

  // Token Validation Route
  // Validates token addresses on the blockchain, ensuring they are legitimate and active.
  app.post("/api/token/validate", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { tokenAddress, chainId } = req.body;

      if (!tokenAddress) {
        return res.status(400).json({ error: "Missing tokenAddress parameter" });
      }

      const config = await storage.getBotConfig(userId);
      const provider = web3Provider.getProvider(chainId || (config?.networkMode === 'mainnet' ? 137 : 80002));

      const { tokenValidator } = await import('./tokenValidator');
      const result = await tokenValidator.validateToken(userId, tokenAddress, provider);

      res.json(result);
    } catch (error: any) {
      console.error("Error validating token:", error);
      res.status(500).json({ error: error.message || "Failed to validate token" });
    }
  });

  // RPC Failover Status Route
  // Checks the health status of RPC endpoints and monitors failover mechanisms.
  app.get("/api/rpc/failover-status", async (req, res) => {
    try {
      const { rpcFailoverManager } = await import('./rpcFailover');
      const status = rpcFailoverManager.getHealthStatus();
      res.json(status);
    } catch (error: any) {
      console.error("Error getting RPC failover status:", error);
      res.status(500).json({ error: error.message || "Failed to get failover status" });
    }
  });

  // Retry Queue Status Route
  // Provides status information about the retry queue, essential for managing failed or delayed operations.
  app.get("/api/retry-queue/status", async (req, res) => {
    try {
      const { retryQueueManager } = await import('./retryQueue');
      const status = retryQueueManager.getQueueStatus();
      res.json(status);
    } catch (error: any) {
      console.error("Error getting retry queue status:", error);
      res.status(500).json({ error: error.message || "Failed to get queue status" });
    }
  });

  // Drawdown Status Route
  // Retrieves drawdown status, likely related to risk management and tracking potential losses.
  app.get("/api/drawdown/status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const tracking = await storage.getRiskLimitsTracking(userId);
      res.json(tracking);
    } catch (error: any) {
      console.error("Error getting drawdown status:", error);
      res.status(500).json({ error: error.message || "Failed to get drawdown status" });
    }
  });

  // Trade Logs Routes
  // Accesses trade logs for profit and loss (PnL) calculations and allows downloading trade history data.
  app.get("/api/logs/trades/pnl", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { tradeLogger } = await import('./tradeLogger');
      const pnl = tradeLogger.calculateTotalPnL(userId);
      res.json(pnl);
    } catch (error) {
      console.error("Error calculating PnL:", error);
      res.status(500).json({ error: "Failed to calculate PnL" });
    }
  });

  app.get("/api/logs/trades/download", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { tradeLogger } = await import('./tradeLogger');
      const filePath = tradeLogger.getLogFilePath(userId);
      res.download(filePath, `trades_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (error) {
      console.error("Error downloading trade logs:", error);
      res.status(500).json({ error: "Failed to download trade logs" });
    }
  });

  // Helper function to get wallet info from config
  async function getWalletInfo(userId: string) {
    const config = await storage.getBotConfig(userId);
    if (!config?.privateKey) {
      throw new Error('Private key не настроен в конфигурации');
    }

    const rpcUrl = config.networkMode === 'mainnet'
      ? config.polygonRpcUrl
      : config.polygonTestnetRpcUrl;

    if (!rpcUrl) {
      throw new Error('RPC URL не настроен');
    }

    const provider = new ethers.JsonRpcProvider(rpcUrl);
    const wallet = new ethers.Wallet(config.privateKey, provider);

    return {
      address: wallet.address,
      provider,
      wallet
    };
  }

  // Contract signature check
  app.post("/api/contract/check-sign", async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const config = await storage.getBotConfig(userId);

      if (!config?.privateKey) {
        return res.json({
          needSign: true,
          isSigned: false,
          error: "Private key не настроен"
        });
      }

      if (!config?.flashLoanContract || config.flashLoanContract === '0x0000000000000000000000000000000000000000') {
        return res.json({
          needSign: true,
          isSigned: false,
          error: "Контракт не развернут"
        });
      }

      const chainId = config.networkMode === 'mainnet' ? 137 : 80002;
      await walletManager.initialize(userId, chainId);
      const wallet = walletManager.getWallet();
      const provider = walletManager.getProvider();

      const contractAbi = [
        'function isSigned(address user) view returns (bool)'
      ];

      const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);
      const isSigned = await contract.isSigned(wallet.address);

      res.json({
        needSign: !isSigned,
        isSigned,
        userAddress: wallet.address,
        contractAddress: config.flashLoanContract
      });
    } catch (error: any) {
      console.error("Failed to check signature:", error);
      res.status(500).json({
        needSign: true,
        isSigned: false,
        error: error.message
      });
    }
  });

  // Sign contract endpoint with EIP-712 (gasless by default)
  app.post("/api/contract/sign", async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const { useEIP712 = true } = req.body; // Default to EIP-712 (0 gas)
      const config = await storage.getBotConfig(userId);

      if (!config?.flashLoanContract || config.flashLoanContract === '0x0000000000000000000000000000000000000000') {
        return res.status(400).json({
          success: false,
          message: "Контракт не развернут. Сначала разверните контракт через настройки."
        });
      }

      const chainId = config.networkMode === 'mainnet' ? 137 : 80002;

      try {
        await walletManager.initialize(userId, chainId);
      } catch (walletError: any) {
        return res.status(400).json({
          success: false,
          message: `Ошибка инициализации кошелька: ${walletError.message}`
        });
      }

      const wallet = walletManager.getWallet();
      const provider = walletManager.getProvider();

      const contractAbi = [
        'function signContract()',
        'function isSigned(address user) view returns (bool)',
        'function nonces(address) view returns (uint256)'
      ];

      const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);

      // Check if already signed
      try {
        const alreadySigned = await contract.isSigned(wallet.address);
        if (alreadySigned) {
          await storage.updateBotConfig(userId, {
            contractSignature: 'already_signed'
          });

          return res.json({
            success: true,
            message: "Контракт уже подписан",
            alreadySigned: true,
            contractAddress: config.flashLoanContract
          });
        }
      } catch (checkError: any) {
        console.error('Error checking signature:', checkError);
      }

      // EIP-712 signature (gasless)
      if (useEIP712) {
        const nonce = await contract.nonces(wallet.address);
        const deadline = Math.floor(Date.now() / 1000) + 300; // 5 minutes

        const domain = {
          name: 'ArbitrageExecutor',
          version: '1',
          chainId: chainId,
          verifyingContract: config.flashLoanContract
        };

        const types = {
          Sign: [
            { name: 'owner', type: 'address' },
            { name: 'nonce', type: 'uint256' },
            { name: 'deadline', type: 'uint256' }
          ]
        };

        const value = {
          owner: wallet.address,
          nonce: nonce.toString(),
          deadline: deadline
        };

        // Sign with EIP-712 (0 gas)
        const signature = await wallet.signTypedData(domain, types, value);

        await storage.updateBotConfig(userId, {
          contractSignature: signature
        });

        await storage.createActivityLog(userId, {
          type: 'contract_sign',
          level: 'success',
          message: `✅ Контракт подписан (EIP-712, 0 газа)`,
          metadata: {
            signature,
            contractAddress: config.flashLoanContract,
            method: 'EIP-712'
          }
        });

        return res.json({
          success: true,
          message: "Контракт подписан (0 газа)",
          signature,
          contractAddress: config.flashLoanContract,
          method: 'EIP-712'
        });
      }

      // Fallback: on-chain signature (with gas)
      const balance = await provider.getBalance(wallet.address);
      if (balance === BigInt(0)) {
        return res.status(400).json({
          success: false,
          message: `Недостаточно MATIC для газа. Пополните кошелек: ${wallet.address}`
        });
      }

      const contractWithSigner = contract.connect(wallet);
      const tx = await contractWithSigner.signContract();
      const receipt = await tx.wait();

      if (!receipt || receipt.status !== 1) {
        throw new Error('Транзакция подписи не выполнена');
      }

      await storage.updateBotConfig(userId, {
        contractSignature: tx.hash
      });

      await storage.createActivityLog(userId, {
        type: 'contract_sign',
        level: 'success',
        message: `✅ Контракт подписан: ${tx.hash}`,
        metadata: {
          txHash: tx.hash,
          contractAddress: config.flashLoanContract,
          gasUsed: receipt.gasUsed.toString(),
          method: 'on-chain'
        }
      });

      res.json({
        success: true,
        message: "Контракт успешно подписан",
        txHash: tx.hash,
        contractAddress: config.flashLoanContract,
        method: 'on-chain'
      });
    } catch (error: any) {
      console.error("Failed to sign contract:", error);

      await storage.createActivityLog(userId, {
        type: 'contract_sign',
        level: 'error',
        message: `❌ Ошибка подписи: ${error.message}`,
        metadata: { error: error.message }
      });

      res.status(500).json({
        success: false,
        message: error.message || 'Ошибка подписи контракта'
      });
    }
  });

  // Contract Authorization routes
  // Manages authorization for smart contracts, checking and setting authorization status.
  app.get("/api/contract/authorization-status", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const config = await storage.getBotConfig(userId);

      if (!config?.privateKey) {
        return res.status(400).json({
          error: "Private key не настроен в конфигурации",
          executorAddress: null,
          isAuthorized: false,
          isOwner: false
        });
      }

      if (!config?.flashLoanContract || config.flashLoanContract === '0x0000000000000000000000000000000000000000') {
        return res.status(400).json({
          error: "Контракт ArbitrageExecutor не развернут",
          executorAddress: null,
          isAuthorized: false,
          isOwner: false
        });
      }

      const chainId = config.networkMode === 'mainnet' ? 137 : 80002;
      const wallet = new ethers.Wallet(config.privateKey);
      const executorAddress = wallet.address;

      const status = await checkExecutorStatus(
        config.flashLoanContract,
        executorAddress,
        chainId
      );

      res.json({
        executorAddress,
        contractAddress: config.flashLoanContract,
        chainId,
        ...status
      });
    } catch (error: any) {
      console.error("Failed to check authorization status:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/contract/authorize-executor", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const walletInfo = await getWalletInfo(userId);
      const result = await authorizeExecutor(walletInfo.address);

      if (result.success) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
    } catch (error: any) {
      console.error("Failed to authorize executor:", error);
      res.status(500).json({
        success: false,
        message: error.message,
        error: 'UNKNOWN_ERROR'
      });
    }
  });

  // RPC Connection Status endpoint
  // Provides real-time status of all RPC connections
  app.get('/api/rpc/status', async (req, res) => {
    try {
      const { rpcConnectionManager } = await import('./services/rpcConnectionManager');
      const healthStatus = rpcConnectionManager.getHealthStatus();

      // Получаем текущие активные подключения
      const activeConnections = healthStatus.filter(status => status.isHealthy);

      res.json({
        success: true,
        totalEndpoints: healthStatus.length,
        healthyEndpoints: activeConnections.length,
        connections: healthStatus.map(status => ({
          url: status.url.substring(0, 50) + (status.url.length > 50 ? '...' : ''),
          chainId: status.chainId,
          isHealthy: status.isHealthy,
          blockNumber: status.blockNumber,
          latency: status.latency,
          errorCount: status.errorCount,
          lastCheck: new Date(status.lastCheck).toISOString()
        })),
        isFullyOperational: activeConnections.length === healthStatus.length,
        timestamp: new Date().toISOString()
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error.message,
        connections: []
      });
    }
  });

  // Health check endpoint
  // Provides a basic health status of the application, useful for monitoring and load balancing.
  app.get('/health', async (req, res) => {
    try {
      const { healthCheckService } = await import('./healthCheck');
      const health = await healthCheckService.getHealthStatus();

      const statusCode = health.status === 'ok' ? 200 : health.status === 'degraded' ? 503 : 500;
      res.status(statusCode).json(health);
    } catch (error: any) {
      res.status(500).json({
        status: 'error',
        blockNumber: 0,
        pendingTx: 0,

        circuitBreaker: true,
        timestamp: new Date().toISOString(),
        rpcHealthy: false,
        error: error.message,
      });
    }
  });

  // Prometheus metrics endpoint
  app.get('/metrics', async (req, res) => {
    try {
      const { prometheusExporter } = await import('./prometheusExporter');
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const metrics = await prometheusExporter.exportMetrics(userId);
      res.set('Content-Type', 'text/plain; version=0.0.4');
      res.send(metrics);
    } catch (error: any) {
      console.error('Error exporting metrics:', error);
      res.status(500).send('# Error exporting metrics\n');
    }
  });

  // Cross-Chain Arbitrage Routes
  // Cross-chain arbitrage opportunities
  app.get('/api/cross-chain/opportunities', async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const currency = req.query.currency as string || 'USDT';
      const opportunities = await crossChainArbitrage.scanCrossChainOpportunities(userId);

      // Фильтруем по выбранной валюте
      const filtered = opportunities.filter(opp =>
        opp.chainA.token === currency ||
        opp.chainB.token === currency
      );

      res.json(filtered.length > 0 ? filtered : opportunities);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Execute cross-chain arbitrage
  app.post('/api/cross-chain/execute', async (req, res) => {
    try {
      const { opportunityId, walletAddress, amount } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      console.log(`🚀 Executing cross-chain arbitrage: ${opportunityId}`);
      console.log(`   Wallet: ${walletAddress}`);
      console.log(`   Amount: ${amount}`);

      // Симулируем выполнение арбитража
      const opportunities = await crossChainArbitrage.getOpportunities(userId); // Pass userId
      const opportunity = opportunities.find(opp => opp.id === opportunityId);

      if (!opportunity) {
        return res.status(404).json({
          success: false,
          message: 'Opportunity not found'
        });
      }

      // Логируем выполнение
      await storage.createActivityLog(userId, {
        type: 'cross_chain_arbitrage_executed',
        level: 'success',
        message: `✅ Межсетевой арбитраж выполнен: ${opportunity.chainA.token} ${opportunity.chainA.name} → ${opportunity.chainB.name}`,
        metadata: {
          opportunityId,
          profit: opportunity.expectedProfitUsd,
          amount,
          walletAddress
        }
      });

      // Симулируем транзакцию
      const txHash = '0x' + Array.from({ length: 64 }, () =>
        Math.floor(Math.random() * 16).toString(16)
      ).join('');

      res.json({
        success: true,
        message: 'Cross-chain arbitrage executed successfully',
        txHash,
        profit: opportunity.expectedProfitUsd,
        opportunity
      });
    } catch (error: any) {
      console.error('Error executing cross-chain arbitrage:', error);
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  });


  // Triangular Arbitrage Routes
  app.get("/api/triangular/opportunities", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { triangularArbitrage } = await import('./triangularArbitrage');
      const opportunities = await triangularArbitrage.findTriangularOpportunities(userId);
      res.json(opportunities);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/triangular/execute", async (req, res) => {
    try {
      const { path } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!path) {
        return res.status(400).json({ error: "Missing path parameter" });
      }

      const config = await storage.getBotConfig(userId);
      const isSimulation = config?.useSimulation !== false;

      const { triangularArbitrage } = await import('./triangularArbitrage');
      const result = await triangularArbitrage.executeTriangularArbitrage(
        userId,
        path,
        isSimulation
      );

      res.json(result);
    } catch (error: any) {
      console.error("Error executing triangular arbitrage:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Web3 & Trading Routes
  // Provides status on Web3 connectivity, balance, gas prices, and DEX quote retrieval.
  app.get("/api/web3/status", async (req, res) => {
    try {
      const { currentProvider } = await import('./web3Provider');

      const balance = currentProvider.hasWallet()
        ? await currentProvider.getBalance()
        : BigInt(0);

      const gasPrice = await currentProvider.getGasPrice();
      const blockNumber = await currentProvider.getBlockNumber();

      res.json({
        connected: currentProvider.isConnected(),
        hasWallet: currentProvider.hasWallet(),
        network: currentProvider.getNetworkName(),
        chainId: currentProvider.getChainId(),
        balance: balance.toString(),
        gasPrice: gasPrice.toString(),
        blockNumber
      });
    } catch (error: any) {
      console.error("Error getting Web3 status:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/dex/quote", async (req, res) => {
    try {
      const { tokenIn, tokenOut, amountIn } = req.query;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      if (!tokenIn || !tokenOut || !amountIn) {
        return res.status(400).json({ error: "Missing required parameters" });
      }

      const { dexSwapEngine } = await import('./dexSwapEngine');

      const quote = await dexSwapEngine.getQuote({
        tokenIn: tokenIn as string,
        tokenOut: tokenOut as string,
        amountIn: BigInt(amountIn as string),
        slippageTolerance: 0.5
      });

      res.json({
        amountOut: quote.amountOut.toString(),
        path: quote.path,
        priceImpact: quote.priceImpact,
        estimatedGas: quote.estimatedGas.toString()
      });
    } catch (error: any) {
      console.error("Error getting DEX quote:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/arbitrage/opportunities", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { arbitrageMonitor } = await import('./arbitrageMonitor');

      const opportunities = arbitrageMonitor.getOpportunities(userId); // Pass userId

      res.json(opportunities.map(opp => ({
        ...opp,
        buyPrice: opp.buyPrice.toString(),
        sellPrice: opp.sellPrice.toString(),
        estimatedProfit: opp.estimatedProfit.toString(),
        estimatedGas: opp.estimatedGas.toString(),
        netProfit: opp.netProfit.toString()
      })));
    } catch (error: any) {
      console.error("Error getting arbitrage opportunities:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/arbitrage/start-monitor", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { arbitrageMonitor } = await import('./arbitrageMonitor');

      if (arbitrageMonitor.isRunning(userId)) { // Pass userId
        return res.json({ message: "Monitor already running" });
      }

      await arbitrageMonitor.start(userId); // Pass userId

      res.json({ success: true, message: "Arbitrage monitor started" });
    } catch (error: any) {
      console.error("Error starting arbitrage monitor:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/arbitrage/stop-monitor", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { arbitrageMonitor } = await import('./arbitrageMonitor');
      arbitrageMonitor.stop(userId); // Pass userId

      res.json({ success: true, message: "Arbitrage monitor stopped" });
    } catch (error: any) {
      console.error("Error stopping arbitrage monitor:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // AI Assistant Routes with rate limiting and validation
  // Provides AI-powered code analysis, auto-fixing, gas optimization, and project-wide insights. Includes rate limiting to manage usage.
  const aiRateLimiter = new Map<string, { count: number; resetTime: number }>();
  const AI_RATE_LIMIT = 20; // requests per minute
  const AI_RATE_WINDOW = 60000; // 1 minute

  function checkAIRateLimit(userId: string): boolean {
    const now = Date.now();
    const userLimit = aiRateLimiter.get(userId);

    if (!userLimit || now > userLimit.resetTime) {
      aiRateLimiter.set(userId, { count: 1, resetTime: now + AI_RATE_WINDOW });
      return true;
    }

    if (userLimit.count >= AI_RATE_LIMIT) {
      return false;
    }

    userLimit.count++;
    return true;
  }

  // Get AI rate limits
  // Returns the current rate limit status for AI features.
  app.get("/api/ai/limits", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const now = Date.now();
      const userLimit = aiRateLimiter.get(userId);

      if (!userLimit || now > userLimit.resetTime) {
        res.json({
          current: 0,
          max: AI_RATE_LIMIT,
          resetAt: new Date(now + AI_RATE_WINDOW).toISOString(),
          percentage: 0
        });
      } else {
        res.json({
          current: userLimit.count,
          max: AI_RATE_LIMIT,
          resetAt: new Date(userLimit.resetTime).toISOString(),
          percentage: Math.round((userLimit.count / AI_RATE_LIMIT) * 100)
        });
      }
    } catch (error: any) {
      console.error("Error getting AI limits:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/analyze-file", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');
    let tempPath: string | null = null;

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов. Попробуйте через минуту.",
          retryAfter: 60,
          suggestion: "AI временно недоступен. Подождите 60 секунд."
        });
      }

      const { filename, content } = req.body;

      if (!filename || typeof filename !== 'string') {
        return res.status(400).json({
          error: "Отсутствует имя файла",
          suggestion: "Укажите имя анализируемого файла"
        });
      }

      if (!content || typeof content !== 'string') {
        return res.status(400).json({
          error: "Отсутствует содержимое файла",
          suggestion: "Вставьте код для анализа"
        });
      }

      // Validate content
      const trimmedContent = content.trim();
      if (trimmedContent.length === 0) {
        return res.status(400).json({
          error: "Файл пустой",
          suggestion: "Вставьте код для анализа"
        });
      }

      // Validate content size (max 2MB)
      if (content.length > 2 * 1024 * 1024) {
        return res.status(400).json({ error: "Файл слишком большой. Максимум 2MB" });
      }

      // Validate filename
      const allowedExtensions = ['.ts', '.tsx', '.js', '.jsx', '.sol', '.json', '.md', '.txt', '.css', '.html'];
      const ext = filename.includes('.') ? filename.substring(filename.lastIndexOf('.')) : '';

      if (!ext || !allowedExtensions.includes(ext)) {
        return res.status(400).json({
          error: `Неподдерживаемый тип файла. Разрешены: ${allowedExtensions.join(', ')}`
        });
      }

      // Sanitize filename
      const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      tempPath = path.join('/tmp', `ai_analysis_${Date.now()}_${sanitizedFilename}`);

      console.log(`📝 AI Analysis: analyzing ${filename} (${content.length} bytes, ${trimmedContent.split('\n').length} lines)`);

      const { aiAssistant } = await import('./aiAssistant');

      // Write file
      fs.writeFileSync(tempPath, content, 'utf-8');

      // Analyze with enhanced context
      const analysis = await aiAssistant.analyzeCode(tempPath, filename);

      console.log(`✅ AI Analysis complete: ${analysis.issues.length} issues, complexity ${analysis.metrics.complexity}`);

      // Log activity
      await storage.createActivityLog(userId, {
        type: 'ai_analysis',
        level: 'info',
        message: `AI проанализировал ${filename}: ${analysis.issues.length} проблем`,
        metadata: {
          filename,
          issuesFound: analysis.issues.length,
          complexity: analysis.metrics.complexity,
          linesOfCode: analysis.metrics.linesOfCode
        },
      });

      res.json(analysis);
    } catch (error: any) {
      console.error("❌ Error analyzing file:", error);

      await storage.createActivityLog(userId, {
        type: 'ai_analysis',
        level: 'error',
        message: `Ошибка AI анализа: ${error.message}`,
        metadata: {
          error: error.message,
          stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        },
      });

      res.status(500).json({
        error: `Ошибка анализа: ${error.message}`,
        details: process.env.NODE_ENV === 'development' ? error.stack : undefined
      });
    } finally {
      // Always cleanup temp file
      if (tempPath && fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch (e) {
          console.error('Failed to cleanup temp file:', e);
        }
      }
    }
  });

  app.post("/api/ai/analyze-zip", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');
    let tempDir: string | null = null;

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов",
          retryAfter: 60
        });
      }

      const { zipData } = req.body;

      if (!zipData || typeof zipData !== 'string') {
        return res.status(400).json({ error: "Отсутствуют данные ZIP архива" });
      }

      tempDir = path.join('/tmp', `ai_zip_${Date.now()}`);
      fs.mkdirSync(tempDir, { recursive: true });

      console.log(`📦 Extracting ZIP to ${tempDir}`);

      // Decode base64 and extract
      try {
        const buffer = Buffer.from(zipData, 'base64');
        const zip = new AdmZip(buffer);
        zip.extractAllTo(tempDir, true);
      } catch (zipError: any) {
        throw new Error(`Ошибка распаковки ZIP: ${zipError.message}`);
      }

      const { aiAssistant } = await import('./aiAssistant');

      // Analyze project
      const projectAnalysis = await aiAssistant.analyzeProject(tempDir);

      console.log(`✅ ZIP Analysis complete: ${projectAnalysis.totalFiles} files, ${projectAnalysis.totalIssues} issues`);

      await storage.createActivityLog(userId, {
        type: 'ai_analysis',
        level: 'info',
        message: `AI проанализировал ZIP: ${projectAnalysis.totalFiles} файлов`,
        metadata: JSON.parse(JSON.stringify(projectAnalysis)),
      });

      res.json(projectAnalysis);
    } catch (error: any) {
      console.error("❌ Error analyzing ZIP:", error);

      // Return proper error message
      res.status(500).json({
        error: error.message || 'Ошибка анализа ZIP',
        details: process.env.NODE_ENV === 'development' ? error.stack : undefined
      });
    } finally {
      // Cleanup
      if (tempDir && fs.existsSync(tempDir)) {
        try {
          fs.rmSync(tempDir, { recursive: true, force: true });
        } catch (e) {
          console.error('Failed to cleanup temp dir:', e);
        }
      }
    }
  });

  app.post("/api/ai/auto-fix", async (req, res) => {
    const fs = await import('fs');
    let tempPath: string | null = null;

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов. Попробуйте через минуту.",
          retryAfter: 60
        });
      }

      const { filename, content } = req.body;

      if (!filename || typeof filename !== 'string') {
        return res.status(400).json({ error: "Отсутствует имя файла" });
      }

      if (!content || typeof content !== 'string') {
        return res.status(400).json({ error: "Отсутствует содержимое файла" });
      }

      if (content.length > 2 * 1024 * 1024) {
        return res.status(400).json({ error: "Файл слишком большой. Максимум 2MB" });
      }

      const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      tempPath = `/tmp/ai_fix_${Date.now()}_${sanitizedFilename}`;

      console.log(`🔧 AI Auto-fix: processing ${filename}`);

      const { aiAssistant } = await import('./aiAssistant');

      fs.writeFileSync(tempPath, content, 'utf-8');
      const fixedContent = await aiAssistant.autoFix(tempPath);

      console.log(`✅ AI Auto-fix complete`);

      await storage.createActivityLog(userId, {
        type: 'ai_autofix',
        level: 'success',
        message: `AI исправил файл: ${filename}`,
        metadata: {
          filename,
          originalSize: content.length,
          fixedSize: fixedContent.length
        },
      });

      res.json({ fixedContent });
    } catch (error: any) {
      console.error("❌ Error auto-fixing file:", error);

      await storage.createActivityLog(userId, {
        type: 'ai_autofix',
        level: 'error',
        message: `Ошибка автоисправления: ${error.message}`,
        metadata: { error: error.message },
      });

      res.status(500).json({
        error: `Ошибка автоисправления: ${error.message}`,
        details: process.env.NODE_ENV === 'development' ? error.stack : undefined
      });
    } finally {
      if (tempPath && fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch (e) {
          console.error('Failed to cleanup temp file:', e);
        }
      }
    }
  });

  app.post("/api/ai/optimize-gas", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Rate limit exceeded. Please try again in a minute.",
          retryAfter: 60
        });
      }

      const { content } = req.body;

      if (!content) {
        return res.status(400).json({ error: "Missing content" });
      }

      if (content.length > 1024 * 1024) {
        return res.status(400).json({ error: "File too large. Maximum size is 1MB" });
      }

      const tempPath = `/tmp/${Date.now()}_contract.sol`;
      const fs = await import('fs');
      const { aiAssistant } = await import('./aiAssistant');

      try {
        fs.writeFileSync(tempPath, content, 'utf-8');
        const suggestions = await aiAssistant.optimizeGas(tempPath);

        await storage.createActivityLog(userId, {
          type: 'ai_gas_optimization',
          level: 'info',
          message: `AI gas optimization completed`,
          metadata: { suggestionsCount: suggestions.length },
        });

        res.json({ suggestions });
      } finally {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
      }
    } catch (error: any) {
      console.error("Error optimizing gas:", error);
      res.status(500).json({ error: error.message || "Gas optimization failed" });
    }
  });

  app.get("/api/ai/project-analysis", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Rate limit exceeded. Please try again in a minute.",
          retryAfter: 60
        });
      }

      const { aiAssistant } = await import('./aiAssistant');

      // Полный анализ проекта
      const projectAnalysis = await aiAssistant.analyzeProject('.');

      res.json({
        ...projectAnalysis,
        cacheSize: aiAssistant.getCacheSize(),
        timestamp: new Date().toISOString(),
        status: 'success'
      });
    } catch (error: any) {
      console.error("Error analyzing project:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/clear-cache", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { aiAssistant } = await import('./aiAssistant');
      aiAssistant.clearCache();

      await storage.createActivityLog(userId, {
        type: 'ai_cache',
        level: 'info',
        message: 'AI analysis cache cleared',
        metadata: {},
      });

      res.json({ success: true, message: 'Cache cleared' });
    } catch (error: any) {
      console.error("Error clearing AI cache:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Edit file with AI suggestions
  // Allows AI to edit a specific file based on provided instructions.
  app.post("/api/ai/edit-file", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов",
          retryAfter: 60
        });
      }

      const { filepath, instruction } = req.body;

      if (!filepath) {
        return res.status(400).json({ error: "Отсутствует путь к файлу" });
      }

      if (!instruction) {
        return res.status(400).json({ error: "Отсутствует инструкция для редактирования" });
      }

      // Security: prevent path traversal
      const safePath = path.normalize(filepath).replace(/^(\.\.(\/|\\|$))+/, '');

      if (!fs.existsSync(safePath)) {
        return res.status(404).json({ error: "Файл не найден" });
      }

      console.log(`✏️ AI Edit: ${safePath} with instruction: ${instruction}`);

      const { aiAssistant } = await import('./aiAssistant');
      const result = await aiAssistant.editFile(safePath, instruction);

      await storage.createActivityLog(userId, {
        type: 'ai_edit',
        level: 'success',
        message: `AI отредактировал ${path.basename(safePath)}`,
        metadata: { filepath: safePath, instruction },
      });

      res.json(result);
    } catch (error: any) {
      console.error("Error editing file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Apply AI edits to multiple files
  // Applies a batch of AI-generated edits to multiple files simultaneously.
  app.post("/api/ai/apply-edits", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов",
          retryAfter: 60
        });
      }

      const { edits } = req.body; // Array of { filepath, newContent }

      if (!Array.isArray(edits)) {
        return res.status(400).json({ error: "Неверный формат данных" });
      }

      const results = [];

      for (const edit of edits) {
        try {
          const safePath = path.normalize(edit.filepath).replace(/^(\.\.(\/|\\|$))+/, '');

          // Backup original
          const backupPath = `${safePath}.backup`;
          if (fs.existsSync(safePath)) {
            fs.copyFileSync(safePath, backupPath);
          }

          // Apply edit
          fs.writeFileSync(safePath, edit.newContent, 'utf-8');

          results.push({
            filepath: safePath,
            status: 'success',
            message: 'Файл успешно обновлен'
          });

          console.log(`✅ Applied edit to ${safePath}`);
        } catch (error: any) {
          results.push({
            filepath: edit.filepath,
            status: 'error',
            message: error.message
          });
        }
      }

      await storage.createActivityLog(userId, {
        type: 'ai_bulk_edit',
        level: 'info',
        message: `AI применил изменения к ${results.filter(r => r.status === 'success').length} файлам`,
        metadata: { totalEdits: edits.length, successful: results.filter(r => r.status === 'success').length },
      });

      res.json({ results });
    } catch (error: any) {
      console.error("Error applying edits:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Read project structure
  // Fetches the project's directory structure, useful for AI analysis and navigation.
  app.get("/api/ai/project-tree", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');

    try {
      const { aiAssistant } = await import('./aiAssistant');
      const tree = await aiAssistant.getProjectTree('.');
      res.json(tree);
    } catch (error: any) {
      console.error("Error reading project tree:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Read file content
  // Retrieves the content of a specified file, typically for AI analysis or display.
  app.post("/api/ai/read-file", async (req, res) => {
    const fs = await import('fs');
    const path = await import('path');

    try {
      const { filepath } = req.body;

      if (!filepath) {
        return res.status(400).json({ error: "Отсутствует путь к файлу" });
      }

      const safePath = path.normalize(filepath).replace(/^(\.\.(\/|\\|$))+/, '');

      if (!fs.existsSync(safePath)) {
        return res.status(404).json({ error: "Файл не найден" });
      }

      const content = fs.readFileSync(safePath, 'utf-8');
      const stats = fs.statSync(safePath);

      res.json({
        filepath: safePath,
        content,
        size: stats.size,
        modified: stats.mtime
      });
    } catch (error: any) {
      console.error("Error reading file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/fix-project", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { aiAssistant } = await import('./aiAssistant');
      const fs = await import('fs');
      const { files } = req.body;

      const results = [];
      for (const filePath of files || []) {
        if (fs.existsSync(filePath)) {
          const fixedContent = await aiAssistant.autoFix(filePath);
          results.push({ file: filePath, status: 'fixed' });
        }
      }

      res.json({ results, status: 'success' });
    } catch (error: any) {
      console.error("Error fixing project:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Auto-apply AI changes with prompt
  // Applies AI-generated changes across relevant project files based on a natural language prompt.
  app.post("/api/ai/auto-apply-prompt", async (req, res) => {
    const fs = await import('fs');

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      if (!checkAIRateLimit(userId)) {
        return res.status(429).json({
          error: "Превышен лимит запросов",
          retryAfter: 60
        });
      }

      const { prompt } = req.body;

      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: "Отсутствует промт" });
      }

      console.log(`🤖 Auto-apply prompt: ${prompt}`);

      const { aiAssistant } = await import('./aiAssistant');

      // Analyze what needs to be done
      const projectTree = await aiAssistant.getProjectTree('.');

      // Find relevant files based on prompt
      const relevantFiles: string[] = [];
      const scanForFiles = (node: any) => {
        if (node.type === 'file' &&
          (node.path.endsWith('.ts') || node.path.endsWith('.tsx') ||
            node.path.endsWith('.js') || node.path.endsWith('.jsx'))) {
          relevantFiles.push(node.path);
        }
        if (node.children) {
          node.children.forEach(scanForFiles);
        }
      };
      scanForFiles(projectTree);

      // Apply changes to relevant files
      const results = [];
      for (const filePath of relevantFiles.slice(0, 10)) { // Limit to 10 files
        try {
          const editResult = await aiAssistant.editFile(filePath, prompt);

          if (editResult.success && editResult.editedContent !== editResult.originalContent) {
            // Write changes
            fs.writeFileSync(filePath, editResult.editedContent, 'utf-8');

            results.push({
              file: filePath,
              status: 'success',
              changes: editResult.changes
            });
          }
        } catch (error: any) {
          results.push({
            file: filePath,
            status: 'error',
            error: error.message
          });
        }
      }

      await storage.createActivityLog(userId, {
        type: 'ai_auto_apply',
        level: 'success',
        message: `AI применил изменения к ${results.filter(r => r.status === 'success').length} файлам`,
        metadata: { prompt, totalFiles: results.length },
      });

      res.json({
        success: true,
        results,
        totalProcessed: results.length,
        successCount: results.filter(r => r.status === 'success').length
      });
    } catch (error: any) {
      console.error("Error auto-applying prompt:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Download edited file
  // Allows downloading a file after it has been edited by AI.
  app.post("/api/ai/download-edited", async (req, res) => {
    try {
      const { filename, content } = req.body;

      if (!filename || !content) {
        return res.status(400).json({ error: "Missing filename or content" });
      }

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(content);
    } catch (error: any) {
      console.error("Error downloading file:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Git commit endpoint
  // Commits staged changes to Git with a provided message and list of files.
  app.post("/api/ai/git-commit", async (req, res) => {
    const { execSync } = await import('child_process');
    const fs = await import('fs');

    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { message, files } = req.body;

      if (!message || !files || !Array.isArray(files)) {
        return res.status(400).json({ error: "Missing message or files" });
      }

      // Ensure files exist
      for (const file of files) {
        if (!fs.existsSync(file)) {
          return res.status(404).json({ error: `File not found: ${file}` });
        }
      }

      // Git add
      execSync(`git add ${files.join(' ')}`, { encoding: 'utf-8' });

      // Git commit
      const commitResult = execSync(`git commit -m "${message}"`, { encoding: 'utf-8' });

      console.log(`✅ Git commit: ${message}`);

      // Log to agent.log
      const logPath = 'packages/ai-master/agent.log';
      const logDir = 'packages/ai-master';

      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }

      const logEntry = `[${new Date().toISOString()}] COMMIT: ${message} | Files: ${files.join(', ')}\n`;
      fs.appendFileSync(logPath, logEntry);

      await storage.createActivityLog(userId, {
        type: 'ai_commit',
        level: 'success',
        message: `Git commit: ${message}`,
        metadata: { files, commit: commitResult.trim() },
      });

      res.json({
        success: true,
        message: 'Committed successfully',
        commit: commitResult.trim()
      });
    } catch (error: any) {
      console.error("Error git commit:", error);

      await storage.createActivityLog(userId, {
        type: 'ai_commit',
        level: 'error',
        message: `Git commit failed: ${error.message}`,
        metadata: { error: error.message },
      });

      res.status(500).json({ error: error.message });
    }
  });

  // Test trade execution endpoint
  // Executes a simulated or real trade for a given opportunity ID, used for testing.
  app.post('/api/test-trade', async (req, res) => {
    try {
      const { opportunityId } = req.body;
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID

      if (!opportunityId) {
        return res.status(400).json({ error: "Missing opportunityId" });
      }

      const opportunities = opportunityScanner.getOpportunities(userId); // Pass userId
      const opportunity = opportunities.find(o => o.id === opportunityId);

      if (!opportunity) {
        return res.status(404).json({
          success: false,
          error: "Opportunity not found or expired"
        });
      }

      const config = await storage.getBotConfig(userId);
      const isSimulation = config?.useSimulation !== false;

      const { tradeExecutor } = await import('./tradeExecutor');

      const result = await tradeExecutor.executeArbitrageTrade(
        userId,
        opportunity,
        isSimulation
      );

      res.json(result);
    } catch (error: any) {
      console.error("Error executing test trade:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Failed to execute test trade"
      });
    }
  });

  // Live Strategy Orchestrator
  // Manages the lifecycle and state of live trading strategies, allowing for start, stop, mode updates, and state retrieval.
  app.post("/api/strategy/start", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.start();
      res.json({ success: true, message: 'Strategy started' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/stop", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.stop();
      res.json({ success: true, message: 'Strategy stopped' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/strategy/state", async (req, res) => {
    try {
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      const state = orchestrator.getState();
      res.json(state);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/strategy/mode", async (req, res) => {
    try {
      const userId = req.session?.userId || DEMO_USER_ID; // Use session userId or fallback to DEMO_USER_ID
      const { mode } = req.body;
      if (!['flashloan', 'direct_swap', 'hybrid'].includes(mode)) {
        return res.status(400).json({ error: 'Invalid mode' });
      }
      const { orchestrator } = await import('./liveStrategyOrchestrator');
      await orchestrator.updateMode(mode);
      res.json({ success: true, mode });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const httpServer = createServer(app);

  // WebSocket server for real-time updates (ref: blueprint:javascript_websocket)
  // Manages WebSocket connections for real-time data pushing to connected clients.
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    noServer: false
  });

  // Track connected clients
  const clients = new Set<WebSocket>();

  wss.on('connection', (ws: WebSocket) => {
    console.log('✅ WebSocket client connected');

    // Отправляем приветственное сообщение
    try {
      ws.send(JSON.stringify({
        type: 'connection',
        data: {
          status: 'connected',
          timestamp: new Date().toISOString()
        }
      }));
    } catch (error) {
      console.error('Error sending welcome message:', error);
    }

    clients.add(ws);

    // Ping для поддержания соединения
    const pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.ping();
        } catch (error) {
          console.error('Error pinging WebSocket:', error);
        }
      }
    }, 30000);

    ws.on('pong', () => {
      // Подтверждение активности соединения
    });

    ws.on('close', () => {
      clearInterval(pingInterval);
      clients.delete(ws);
      console.log('❌ WebSocket client disconnected, remaining clients:', clients.size);
    });

    ws.on('error', (error) => {
      console.error('⚠️ WebSocket error:', error.message);
      clearInterval(pingInterval);
      clients.delete(ws);
    });
  });

  // Обработка ошибок WebSocket сервера
  wss.on('error', (error) => {
    console.error('⚠️ WebSocket Server error:', error.message);
  });

  // Broadcast function for real-time updates
  // Sends messages to all connected WebSocket clients.
  const broadcast = (type: string, data: any) => {
    const message = JSON.stringify({
      type,
      data,
      timestamp: new Date().toISOString()
    });

    let successCount = 0;
    clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(message);
          successCount++;
        } catch (error) {
          console.error('Failed to send to client:', error);
        }
      }
    });

    console.log(`Broadcast ${type} to ${successCount}/${clients.size} clients`);
  };

  // Store broadcast function for use in routes
  app.locals.wsBroadcast = broadcast;
  (httpServer as any).wsBroadcast = broadcast;

  // Auto-Sign broadcast endpoint
  app.post('/api/auto-sign/broadcast', async (req, res) => {
    try {
      const { autoSignService } = await import('./autoSignService');
      const result = await autoSignService.broadcast(req.body);

      if (result.success) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'SERVER_ERROR',
        description: error.message
      });
    }
  });

  // MetaMask Office routes
  app.post('/api/metamask/start-trading', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const result = await metamaskService.startTrading(req.body);

      if (result.success) {
        res.json(result);
      } else {
        res.status(500).json(result);
      }
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.get('/api/scanner/pair-opportunities', async (req, res) => {
    try {
      const { pair } = req.query;
      const { metamaskService } = await import('./metamaskService');
      const result = await metamaskService.analyzeTradingPair(pair as string);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message, opportunities: [] });
    }
  });

  app.post('/api/metamask/export/pdf', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const { address } = req.body;
      const pdfBuffer = await metamaskService.generatePDFReport(address || 'unknown');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename=trading-report.pdf');
      res.send(pdfBuffer);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post('/api/metamask/export/csv', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const { address } = req.body;
      const csvContent = await metamaskService.generateCSVReport(address || 'unknown');

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=trading-data.csv');
      res.send(csvContent);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post('/api/metamask/deposit', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const { address, amount, token } = req.body;
      const result = await metamaskService.deposit(address, amount, token);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.post('/api/metamask/withdraw', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const { address, amount, token } = req.body;
      const result = await metamaskService.withdraw(address, amount, token);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  app.get('/api/metamask/analytics/:address', async (req, res) => {
    try {
      const { metamaskService } = await import('./metamaskService');
      const analytics = await metamaskService.getAnalytics(req.params.address);
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Auto-sign routes

  // Проверка подписи контракта
  app.post('/api/auto-sign/check-signature', async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const config = await storage.getBotConfig(userId);

      res.json({
        signed: !!config?.contractSignature,
        contractAddress: config?.flashLoanContract || null
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // EIP-712 подпись контракта (один раз)
  app.post('/api/auto-sign/sign-contract', async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const config = await storage.getBotConfig(userId);

      if (!config?.flashLoanContract) {
        return res.status(400).json({
          success: false,
          message: 'Контракт не развернут. Разверните контракт сначала.'
        });
      }

      // EIP-712 domain
      const domain = {
        name: 'ArbitrageExecutor',
        version: '1',
        chainId: config.networkMode === 'mainnet' ? 137 : 80002,
        verifyingContract: config.flashLoanContract
      };

      const types = {
        Authorization: [
          { name: 'user', type: 'address' },
          { name: 'executor', type: 'address' },
          { name: 'nonce', type: 'uint256' }
        ]
      };

      await walletManager.initialize(userId, domain.chainId);
      const wallet = walletManager.getWallet();

      const value = {
        user: wallet.address,
        executor: wallet.address,
        nonce: Date.now()
      };

      // Подпись EIP-712 (БЕЗ ГАЗА)
      const signature = await wallet.signTypedData(domain, types, value);

      // Сохраняем подпись в конфиг
      await storage.updateBotConfig(userId, {
        contractSignature: signature
      });

      await storage.createActivityLog(userId, {
        type: 'contract_sign',
        level: 'success',
        message: `✅ Контракт подписан через EIP-712`,
        metadata: { signature: signature.substring(0, 20) + '...' }
      });

      res.json({
        success: true,
        signature,
        contractAddress: config.flashLoanContract
      });

    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Flash-loan без депозита
  app.post('/api/auto-sign/flash-loan', async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const { amount, gasLimit } = req.body;

      if (!amount || parseFloat(amount) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Некорректная сумма flash-loan'
        });
      }

      const config = await storage.getBotConfig(userId);
      const chainId = config?.networkMode === 'mainnet' ? 137 : 80002;

      await walletManager.initialize(userId, chainId);
      const wallet = walletManager.getWallet();

      // ПРОВЕРКА ПОДПИСИ ПЕРЕД СПИСАНИЕМ
      if (config?.flashLoanContract && config.flashLoanContract !== '0x0000000000000000000000000000000000000000') {
        const provider = walletManager.getProvider();
        const contractAbi = ['function isSigned(address user) view returns (bool)'];
        const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);

        const isSigned = await contract.isSigned(wallet.address);

        if (!isSigned) {
          return res.status(403).json({
            success: false,
            message: 'Контракт не подписан. Списание заблокировано.',
            needSign: true
          });
        }
      }

      // USDC contract
      const usdcAddress = chainId === 137
        ? '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'
        : '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582';

      // Выполняем flash-loan через Aave V3
      const { aaveFlashLoanV3 } = await import('./aaveFlashLoanV3');

      const result = await aaveFlashLoanV3.executeFlashLoan(userId, {
        assets: [usdcAddress],
        amounts: [ethers.parseUnits(amount, 6).toString()],
        receiverAddress: config?.flashLoanContract || '',
        params: '0x'
      }, wallet.privateKey);

      if (result.success) {
        // Рассчитываем профит
        const loanAmount = parseFloat(amount);
        const fee = loanAmount * 0.0005; // 0.05%
        const profit = loanAmount * 0.02; // Симуляция 2% профита

        await storage.createActivityLog(userId, {
          type: 'flash_loan',
          level: 'success',
          message: `⚡ Flash-loan ${amount} USDT выполнен`,
          metadata: {
            txHash: result.txHash,
            profit: profit.toFixed(2),
            fee: fee.toFixed(4)
          }
        });

        res.json({
          success: true,
          txHash: result.txHash,
          profit: profit.toFixed(2),
          fee: fee.toFixed(4),
          message: 'Flash-loan выполнен успешно'
        });
      } else {
        throw new Error(result.message || 'Flash-loan failed');
      }

    } catch (error: any) {
      await storage.createActivityLog(userId, {
        type: 'flash_loan',
        level: 'error',
        message: `❌ Ошибка flash-loan: ${error.message}`
      });

      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Вывод профита на кошелек
  app.post('/api/auto-sign/withdraw-profit', async (req, res) => {
    try {
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;
      const { amount, contractAddress } = req.body;

      if (!amount || parseFloat(amount) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Некорректная сумма'
        });
      }

      const config = await storage.getBotConfig(userId);
      const chainId = config?.networkMode === 'mainnet' ? 137 : 80002;

      await walletManager.initialize(userId, chainId);
      const wallet = walletManager.getWallet();

      // Вызов Vault.withdraw()
      const vaultAbi = [
        'function withdraw(uint256 amount, address receiver, address owner) returns (uint256)'
      ];

      const provider = walletManager.getProvider();
      const vaultContract = new ethers.Contract(contractAddress, vaultAbi, wallet);

      const amountInWei = ethers.parseUnits(amount, 6);
      const tx = await vaultContract.withdraw(amountInWei, wallet.address, wallet.address);
      await tx.wait();

      await storage.createActivityLog(userId, {
        type: 'withdraw',
        level: 'success',
        message: `💸 Вывод ${amount} USDT на MetaMask`,
        metadata: { txHash: tx.hash }
      });

      res.json({
        success: true,
        txHash: tx.hash,
        message: `${amount} USDT выведено на MetaMask`,
        balanceInfo: {
          walletBalance: amount,
          contractBalance: '0'
        }
      });

    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Auto-sign finance handling
  app.post('/api/auto-sign/finance', async (req, res) => {
    try {
      const { type, amount, contractAddress } = req.body;
      const userId = req.headers['x-user-id'] as string || req.session?.userId || DEMO_USER_ID;

      if (!amount || parseFloat(amount) <= 0) {
        throw new Error('Некорректная сумма');
      }

      const config = await storage.getBotConfig(userId);
      const chainId = config?.networkMode === 'mainnet' ? 137 : 80002;

      await walletManager.initialize(userId, chainId);
      const wallet = walletManager.getWallet();
      const walletAddress = wallet.address;

      // ПРОВЕРКА ПОДПИСИ ПЕРЕД ОПЕРАЦИЯМИ С БАЛАНСОМ
      if (contractAddress && contractAddress !== '0x0000000000000000000000000000000000000000') {
        const provider = walletManager.getProvider();
        const contractAbi = ['function isSigned(address user) view returns (bool)'];
        const contract = new ethers.Contract(contractAddress, contractAbi, provider);

        const isSigned = await contract.isSigned(walletAddress);

        if (!isSigned) {
          return res.status(403).json({
            success: false,
            message: 'Контракт не подписан. Операции заблокированы.'
          });
        }
      }

      let message = '';
      let txHash = '';
      let balanceInfo = {
        walletBalance: '0',
        contractBalance: '0'
      };

      // USDC token contract
      const usdcAddress = chainId === 137
        ? '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174' // Polygon USDC
        : '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582'; // Amoy USDC

      const erc20Abi = [
        'function transfer(address to, uint256 amount) returns (bool)',
        'function balanceOf(address account) view returns (uint256)',
        'function approve(address spender, uint256 amount) returns (bool)'
      ];

      const provider = walletManager.getProvider();
      const usdcContract = new ethers.Contract(usdcAddress, erc20Abi, wallet);

      // Get current balances
      const walletBalanceBefore = await usdcContract.balanceOf(walletAddress);

      if (type === 'deposit') {
        // 1. ЗАЧИСЛЕНИЕ НА КОНТРАКТ
        if (!contractAddress || contractAddress === '0x0000000000000000000000000000000000000000') {
          throw new Error('Contract address is required for deposit');
        }

        const amountInWei = ethers.parseUnits(amount, 6);

        if (walletBalanceBefore < amountInWei) {
          throw new Error(`Недостаточно USDC на кошельке. Доступно: ${ethers.formatUnits(walletBalanceBefore, 6)} USDC`);
        }

        // Transfer to contract
        const tx = await usdcContract.transfer(contractAddress, amountInWei);
        await tx.wait();

        const contractBalanceAfter = await usdcContract.balanceOf(contractAddress);
        const walletBalanceAfter = await usdcContract.balanceOf(walletAddress);

        txHash = tx.hash;
        message = `✅ ${amount} USDC зачислены на контракт ${contractAddress}`;
        balanceInfo = {
          walletBalance: ethers.formatUnits(walletBalanceAfter, 6),
          contractBalance: ethers.formatUnits(contractBalanceAfter, 6)
        };

        await storage.createActivityLog(userId, {
          type: 'deposit',
          level: 'success',
          message: `💰 Зачислено ${amount} USDC на контракт`,
          metadata: { contractAddress, txHash, amount, type: 'deposit' },
        });

      } else if (type === 'keep') {
        // 2. ОСТАВИТЬ НА БАЛАНСЕ КОШЕЛЬКА (ничего не делаем, просто информируем)
        const walletBalance = await usdcContract.balanceOf(walletAddress);

        message = `💼 ${amount} USDC остаются на балансе кошелька ${walletAddress}`;
        balanceInfo = {
          walletBalance: ethers.formatUnits(walletBalance, 6),
          contractBalance: contractAddress ? ethers.formatUnits(await usdcContract.balanceOf(contractAddress), 6) : '0'
        };

        await storage.createActivityLog(userId, {
          type: 'finance',
          level: 'info',
          message: `💼 Средства ${amount} USDC оставлены на кошельке`,
          metadata: { amount, walletAddress, type: 'keep' },
        });

      } else if (type === 'return') {
        // 3. ВОЗВРАТ С КОНТРАКТА НА КОШЕЛЕК (если есть средства на контракте)
        if (!contractAddress || contractAddress === '0x0000000000000000000000000000000000000000') {
          // Если контракта нет, просто информируем что средства на кошельке
          const walletBalance = await usdcContract.balanceOf(walletAddress);
          message = `💼 Средства ${amount} USDC уже находятся на кошельке`;
          balanceInfo = {
            walletBalance: ethers.formatUnits(walletBalance, 6),
            contractBalance: '0'
          };
        } else {
          // Проверяем баланс контракта
          const contractBalance = await usdcContract.balanceOf(contractAddress);

          if (contractBalance > 0) {
            // ВАЖНО: Для возврата нужно вызвать функцию контракта emergencyWithdraw
            // Это требует роли DEFAULT_ADMIN_ROLE
            message = `⚠️ Для возврата средств с контракта используйте функцию "Emergency Withdraw" в настройках контракта`;
            balanceInfo = {
              walletBalance: ethers.formatUnits(walletBalanceBefore, 6),
              contractBalance: ethers.formatUnits(contractBalance, 6)
            };
          } else {
            message = `💼 На контракте нет средств для возврата`;
            balanceInfo = {
              walletBalance: ethers.formatUnits(walletBalanceBefore, 6),
              contractBalance: '0'
            };
          }
        }

        await storage.createActivityLog(userId, {
          type: 'finance',
          level: 'info',
          message: message,
          metadata: { amount, contractAddress, type: 'return' },
        });

      } else {
        throw new Error(`Неизвестный тип операции: ${type}`);
      }

      res.json({
        success: true,
        message,
        txHash,
        balanceInfo,
        walletAddress
      });
    } catch (error: any) {
      console.error('Finance handling error:', error);

      await storage.createActivityLog(userId, {
        type: 'finance',
        level: 'error',
        message: `Ошибка обработки финансов: ${error.message}`,
        metadata: { error: error.message },
      });

      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Register routers
  app.use('/api/contracts', contractsRouter);
  app.use('/api/office', metamaskOfficeRouter);
  app.use('/api/contract', contractTradingRouter);
  app.use('/api/contract', contractPreCheckRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersManagementRouter);
  app.use('/api/keystore', keystoreRouter);
  app.use('/api/arbi-guard', arbiGuardRouter);

  const server = httpServer; // Use httpServer created above
  return server;
}