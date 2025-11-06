import { Router } from 'express';
import { z } from 'zod';
import { insertTradingStrategySchema, insertStrategyExecutionSchema } from '@shared/schema';
import type { TradingStrategy, StrategyExecution } from '@shared/schema';

const router = Router();

const inMemoryStrategies: TradingStrategy[] = [];
const inMemoryExecutions: StrategyExecution[] = [];
let strategyIdCounter = 1;
let executionIdCounter = 1;

router.post('/strategies', async (req, res) => {
  try {
    const data = insertTradingStrategySchema.parse(req.body);
    
    const newStrategy: TradingStrategy = {
      id: strategyIdCounter++,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    inMemoryStrategies.push(newStrategy);
    
    res.json(newStrategy);
  } catch (error) {
    res.status(400).json({ error: 'Invalid strategy data', details: error });
  }
});

router.get('/strategies', async (req, res) => {
  const userId = req.query.userId as string || 'demo-user-1';
  const strategies = inMemoryStrategies.filter(s => s.userId === userId);
  res.json(strategies);
});

router.get('/strategies/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  const strategy = inMemoryStrategies.find(s => s.id === id);
  
  if (!strategy) {
    return res.status(404).json({ error: 'Strategy not found' });
  }
  
  res.json(strategy);
});

router.post('/execute', async (req, res) => {
  try {
    const { strategyId, ...data } = req.body;
    
    const strategy = inMemoryStrategies.find(s => s.id === strategyId);
    if (!strategy) {
      return res.status(404).json({ error: 'Strategy not found' });
    }
    
    const execution: StrategyExecution = {
      id: executionIdCounter++,
      strategyId,
      userId: strategy.userId,
      ...data,
      executedAt: new Date(),
    };
    
    inMemoryExecutions.push(execution);
    
    res.json({ 
      success: true, 
      execution,
      message: 'Strategy executed successfully' 
    });
  } catch (error) {
    res.status(400).json({ error: 'Execution failed', details: error });
  }
});

router.get('/analytics', async (req, res) => {
  const userId = req.query.userId as string || 'demo-user-1';
  const executions = inMemoryExecutions.filter(e => e.userId === userId);
  
  const totalPnl = executions.reduce((sum, e) => sum + (e.profitUsdc || 0), 0);
  const successfulTrades = executions.filter(e => e.status === 'success').length;
  const failedTrades = executions.filter(e => e.status === 'failed').length;
  const totalGasSpent = executions.reduce((sum, e) => sum + (e.gasSpentUsdc || 0), 0);
  
  res.json({
    totalPnl,
    successfulTrades,
    failedTrades,
    totalTrades: executions.length,
    totalGasSpent,
    winRate: executions.length > 0 ? successfulTrades / executions.length : 0,
    healthFactor: 1.05,
    currentPrice: 2500.0,
  });
});

router.post('/withdraw', async (req, res) => {
  try {
    const { userId, amount } = req.body;
    
    const executions = inMemoryExecutions.filter(e => e.userId === userId);
    const totalProfit = executions.reduce((sum, e) => sum + (e.profitUsdc || 0), 0);
    
    if (amount > totalProfit) {
      return res.status(400).json({ error: 'Insufficient funds' });
    }
    
    res.json({
      success: true,
      amount,
      txHash: `0x${Math.random().toString(16).substring(2, 66)}`,
      message: 'Withdrawal successful'
    });
  } catch (error) {
    res.status(400).json({ error: 'Withdrawal failed', details: error });
  }
});

export default router;
