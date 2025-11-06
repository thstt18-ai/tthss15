import { ethers } from 'ethers';
import { storage } from '../storage';

interface BalanceCache {
  balance: string;
  timestamp: number;
  warning?: string;
}

const CACHE_DURATION_MS = 30 * 1000;
const balanceCache = new Map<string, BalanceCache>();

export class ContractBalanceService {
  private static instance: ContractBalanceService;
  
  private constructor() {}
  
  static getInstance(): ContractBalanceService {
    if (!ContractBalanceService.instance) {
      ContractBalanceService.instance = new ContractBalanceService();
    }
    return ContractBalanceService.instance;
  }

  async getContractBalance(userId: string = 'demo-user-1'): Promise<{
    balance: number;
    maxTrading: number;
    flashFee: number;
    gasCushion: number;
    currency: string;
    cached: boolean;
    warning?: string;
  }> {
    const cacheKey = `balance_${userId}`;
    const now = Date.now();
    
    const cached = balanceCache.get(cacheKey);
    if (cached && (now - cached.timestamp) < CACHE_DURATION_MS) {
      const balance = parseFloat(cached.balance);
      const flashFee = balance * 0.005;
      const gasCushion = 1;
      const maxTrading = Math.max(0, balance - flashFee - gasCushion);
      
      return {
        balance,
        maxTrading,
        flashFee,
        gasCushion,
        currency: 'USDT',
        cached: true,
        warning: cached.warning
      };
    }

    try {
      const config = await storage.getBotConfig(userId);
      const contractAddress = config?.flashLoanContract;
      
      if (!contractAddress || contractAddress === '0x0000000000000000000000000000000000000000') {
        console.warn('⚠️ Contract address not configured, showing zero balance');
        const realBalance = 0;
        const flashFee = 0;
        const gasCushion = 0;
        const maxTrading = 0;
        
        balanceCache.set(cacheKey, {
          balance: realBalance.toString(),
          timestamp: now,
          warning: 'Контракт не настроен. Баланс: 0 USDT.'
        });
        
        return {
          balance: realBalance,
          maxTrading,
          flashFee,
          gasCushion,
          currency: 'USDT',
          cached: false,
          warning: 'Контракт не настроен. Баланс: 0 USDT.'
        };
      }

      const rpcUrl = process.env.POLYGON_RPC || process.env.POLYGON_RPC_URL || process.env.MAINNET_RPC_URL || 'https://polygon-rpc.com';
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      
      const ArbitrageExecutorABI = [
        'function getContractBalance() external view returns (uint256)'
      ];
      
      const contract = new ethers.Contract(contractAddress, ArbitrageExecutorABI, provider);
      
      const balanceWei = await contract.getContractBalance();
      const balanceUsdt = parseFloat(ethers.formatUnits(balanceWei, 6));
      
      const flashFee = balanceUsdt * 0.005;
      const gasCushion = 1;
      const maxTrading = Math.max(0, balanceUsdt - flashFee - gasCushion);
      
      balanceCache.set(cacheKey, {
        balance: balanceUsdt.toString(),
        timestamp: now
      });
      
      console.log(`✅ Real contract balance: ${balanceUsdt.toFixed(2)} USDT (max trading: ${maxTrading.toFixed(2)} USDT)`);
      
      return {
        balance: balanceUsdt,
        maxTrading,
        flashFee,
        gasCushion,
        currency: 'USDT',
        cached: false
      };
    } catch (error: any) {
      console.error('❌ Failed to get contract balance from RPC:', error.message);
      
      if (cached) {
        console.log('⚠️ RPC unavailable, returning cached balance');
        const balance = parseFloat(cached.balance);
        const flashFee = balance * 0.005;
        const gasCushion = 1;
        const maxTrading = Math.max(0, balance - flashFee - gasCushion);
        
        return {
          balance,
          maxTrading,
          flashFee,
          gasCushion,
          currency: 'USDT',
          cached: true,
          warning: 'RPC недоступен. Показан кэшированный баланс.'
        };
      }
      
      console.log('⚠️ RPC unavailable and no cache, showing zero balance');
      const realBalance = 0;
      const flashFee = 0;
      const gasCushion = 0;
      const maxTrading = 0;
      
      balanceCache.set(cacheKey, {
        balance: realBalance.toString(),
        timestamp: now,
        warning: 'RPC недоступен. Баланс: 0 USDT.'
      });
      
      return {
        balance: realBalance,
        maxTrading,
        flashFee,
        gasCushion,
        currency: 'USDT',
        cached: false,
        warning: 'RPC недоступен. Баланс: 0 USDT.'
      };
    }
  }

  clearCache(userId: string = 'demo-user-1'): void {
    const cacheKey = `balance_${userId}`;
    balanceCache.delete(cacheKey);
    console.log(`🗑️ Balance cache cleared for ${userId}`);
  }
}

export const contractBalanceService = ContractBalanceService.getInstance();
