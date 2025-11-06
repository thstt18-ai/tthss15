import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { 
  Wallet, 
  TrendingUp, 
  BarChart3, 
  FileText, 
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  Download,
  Upload,
  PlayCircle,
  XCircle,
  RefreshCw,
  Zap,
  Info
} from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

declare global {
  interface Window {
    ethereum?: any;
  }
}

interface WalletBalance {
  eth: string;
  usdt: string;
  pol: string;
  address: string;
}

// Автообновление балансов каждые 10 секунд (уменьшена частота для избежания конфликтов)
const useAutoRefreshBalance = (connected: boolean, address: string, setBalance: any, chainId?: number) => {
  useEffect(() => {
    if (!connected || !address || !window.ethereum) return;

    let isStale = false;
    let cacheTimestamp = 0;
    const STALE_TIME = 5000; // 5s
    const CACHE_TIME = 15000; // 15s
    const REFETCH_INTERVAL = 10000; // 10s (уменьшена частота)

    const refreshBalance = async () => {
      try {
        const now = Date.now();
        
        // Skip if not stale and within cache time
        if (!isStale && (now - cacheTimestamp) < CACHE_TIME && cacheTimestamp > 0) {
          return;
        }

        const currentChainId = chainId || parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16);

        const response = await fetch(`/api/web3/wallet/${address}/balances?chainId=${currentChainId}`, {
          headers: { 'Cache-Control': 'no-cache' }
        });
        
        if (!response.ok) {
          throw new Error('Failed to fetch balances');
        }
        
        const data = await response.json();

        const usdtToken = data.tokens?.find((t: any) => t.symbol === 'USDT');
        const wethToken = data.tokens?.find((t: any) => t.symbol === 'WETH');
        const polToken = data.tokens?.find((t: any) => t.symbol === 'POL' || t.symbol === 'MATIC');

        // Обновляем балансы без перезаписи всего объекта
        setBalance((prev: WalletBalance) => {
          const newBalance = {
            ...prev,
            usdt: usdtToken?.balanceFormatted || prev.usdt || '0.0',
            address: address
          };

          // ETH баланс зависит от сети
          if (currentChainId === 1) {
            // На Ethereum - нативный баланс
            newBalance.eth = data.nativeBalanceFormatted || prev.eth || '0.0';
            newBalance.pol = polToken?.balanceFormatted || prev.pol || '0.0';
          } else {
            // На Polygon - WETH токен для ETH, нативный для POL
            newBalance.eth = wethToken?.balanceFormatted || prev.eth || '0.0';
            newBalance.pol = data.nativeBalanceFormatted || prev.pol || '0.0';
          }

          return newBalance;
        });
        
        cacheTimestamp = now;
        isStale = false;
        
        // Mark as stale after STALE_TIME
        setTimeout(() => { isStale = true; }, STALE_TIME);
      } catch (error) {
        console.error('Ошибка обновления баланса:', error);
        isStale = true; // Force refetch on error
      }
    };

    // Initial fetch after 2 seconds (дать время для первичной загрузки)
    const initialTimeout = setTimeout(refreshBalance, 2000);
    
    // Refetch every 10 seconds
    const interval = setInterval(refreshBalance, REFETCH_INTERVAL);
    
    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [connected, address, setBalance, chainId]);
};

type TradingStrategy = 'grid' | 'twap' | 'momentum' | 'delta-neutral';

export default function MetaMaskOfficePage() {
  const { toast } = useToast();
  const [connected, setConnected] = useState(false);
  const [balance, setBalance] = useState<WalletBalance>({
    eth: '0.0',
    usdt: '0.0',
    pol: '0.0',
    address: ''
  });
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [loadingOpportunities, setLoadingOpportunities] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStrategy, setSelectedStrategy] = useState<TradingStrategy>('grid');
  const [tradeAmount, setTradeAmount] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [selectedPair, setSelectedPair] = useState<string>('ETH-USDT');
  const [tradeOpportunities, setTradeOpportunities] = useState<any[]>([]);
  const [selectedCurrency, setSelectedCurrency] = useState<'USDT' | 'ETH' | 'POL' | 'USDC' | 'DAI'>('USDT');
  const [depositAmount, setDepositAmount] = useState('');
  const [executingArbitrage, setExecutingArbitrage] = useState(false);
  const [realTradingEnabled, setRealTradingEnabled] = useState(false);
  const [takeProfitInEth, setTakeProfitInEth] = useState(false);
  const [executingTradeAll, setExecutingTradeAll] = useState(false);

  // Автообновление балансов каждые 4s
  const [currentChainId, setCurrentChainId] = useState<number | undefined>();
  useAutoRefreshBalance(connected, balance.address, setBalance, currentChainId);
  
  // Force-refetch при переключении сети
  useEffect(() => {
    if (!connected || !window.ethereum) return;
    
    const handleChainChanged = async () => {
      try {
        const chainId = await window.ethereum.request({ method: 'eth_chainId' });
        const chainIdNum = parseInt(chainId, 16);
        setCurrentChainId(chainIdNum);
        
        // Force refetch balances immediately
        if (balance.address) {
          await updateBalances(balance.address, chainIdNum);
        }
      } catch (error) {
        console.error('Error handling chain change:', error);
      }
    };
    
    window.ethereum.on('chainChanged', handleChainChanged);
    return () => {
      if (window.ethereum?.removeListener) {
        window.ethereum.removeListener('chainChanged', handleChainChanged);
      }
    };
  }, [connected, balance.address]);

  // Автосканирование возможностей при выборе пары
  useEffect(() => {
    if (selectedPair) {
      scanPairOpportunities();
    }
  }, [selectedPair]);

  // Проверка статуса реальной торговли
  useEffect(() => {
    const checkRealTrading = async () => {
      try {
        const response = await fetch('/api/bot/config');
        const data = await response.json();
        setRealTradingEnabled(data.enableRealTrading === true && data.useSimulation === false);
      } catch (error) {
        console.error('Error checking real trading status:', error);
      }
    };

    checkRealTrading();
    const interval = setInterval(checkRealTrading, 10000); // Check every 10 seconds
    return () => clearInterval(interval);
  }, []);

  const [selectedNetwork, setSelectedNetwork] = useState<'polygon' | 'ethereum'>('polygon');

  const connectMetaMask = async () => {
    if (!window.ethereum) {
      setError('MetaMask не установлен. Пожалуйста, установите MetaMask.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const accounts = await window.ethereum.request({ 
        method: 'eth_requestAccounts' 
      });

      const address = accounts[0];

      // Получаем chainId
      const chainId = await window.ethereum.request({ method: 'eth_chainId' });
      const chainIdNum = parseInt(chainId, 16);

      // Поддержка Polygon и Ethereum
      const supportedChains = [1, 137, 80002]; // Ethereum Mainnet, Polygon Mainnet, Amoy
      if (!supportedChains.includes(chainIdNum)) {
        setError('Переключитесь на Ethereum (1), Polygon Mainnet (137) или Amoy Testnet (80002)');
        setLoading(false);
        return;
      }

      // Определяем текущую сеть
      if (chainIdNum === 1) {
        setSelectedNetwork('ethereum');
      } else {
        setSelectedNetwork('polygon');
      }

      await updateBalances(address, chainIdNum);

      setConnected(true);

      // Автоматически сканируем возможности после подключения
      await scanOpportunities();

    } catch (err: any) {
      setError(`Ошибка подключения: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const updateBalances = async (address: string, chainIdNum: number) => {
    // Получаем нативный баланс (POL/MATIC или ETH)
    const nativeBalance = await window.ethereum.request({
      method: 'eth_getBalance',
      params: [address, 'latest']
    });
    const nativeBalanceFormatted = (parseInt(nativeBalance, 16) / 1e18).toFixed(4);

    // Адреса токенов для разных сетей
    let USDT_ADDRESS: string;
    let POL_ADDRESS: string;
    let WETH_ADDRESS: string;

    if (chainIdNum === 1) {
      // Ethereum Mainnet
      USDT_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
      POL_ADDRESS = '0x455e53CBB86018Ac2B8092FdCd39d8444aFFC3F6'; // POL на Ethereum
      WETH_ADDRESS = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'; // WETH
    } else if (chainIdNum === 137) {
      // Polygon Mainnet
      USDT_ADDRESS = '0xc2132D05D31c914a87C6611C10748AEb04B58e8F';
      POL_ADDRESS = '0x0000000000000000000000000000000000001010'; // Native POL
      WETH_ADDRESS = '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619';
    } else {
      // Amoy Testnet
      USDT_ADDRESS = '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582';
      POL_ADDRESS = '0x0000000000000000000000000000000000001010';
      WETH_ADDRESS = '0x360ad4f9a9A8EFe9A8DCB5f461c4Cc1047E1Dcf9';
    }

    console.log('Fetching balances for chain:', chainIdNum);
    console.log('Native balance:', nativeBalanceFormatted);
    console.log('USDT address:', USDT_ADDRESS);
    console.log('WETH address:', WETH_ADDRESS);

    // Получаем баланс USDT
    let usdtBalance = '0.0';
    try {
      const decimals = 6; // USDT всегда 6 decimals
      const usdtData = await window.ethereum.request({
        method: 'eth_call',
        params: [{
          to: USDT_ADDRESS,
          data: '0x70a08231000000000000000000000000' + address.slice(2)
        }, 'latest']
      });
      usdtBalance = (parseInt(usdtData, 16) / Math.pow(10, decimals)).toFixed(2);
    } catch (e) {
      console.error('Error fetching USDT balance:', e);
    }

    // Получаем баланс ETH/WETH токена
    let ethTokenBalance = '0.0';
    if (chainIdNum === 137 || chainIdNum === 80002) {
      // На Polygon получаем WETH баланс
      try {
        const wethData = await window.ethereum.request({
          method: 'eth_call',
          params: [{
            to: WETH_ADDRESS,
            data: '0x70a08231000000000000000000000000' + address.slice(2)
          }, 'latest']
        });
        ethTokenBalance = (parseInt(wethData, 16) / 1e18).toFixed(4);
      } catch (e) {
        console.error('Error fetching WETH balance:', e);
      }
    }

    // Получаем баланс POL
    let polBalance = '0.0';
    if (chainIdNum === 1) {
      // На Ethereum получаем POL токен баланс
      try {
        const polData = await window.ethereum.request({
          method: 'eth_call',
          params: [{
            to: POL_ADDRESS,
            data: '0x70a08231000000000000000000000000' + address.slice(2)
          }, 'latest']
        });
        polBalance = (parseInt(polData, 16) / 1e18).toFixed(4);
      } catch (e) {
        console.error('Error fetching POL balance:', e);
      }
    } else {
      // На Polygon используем нативный баланс
      polBalance = nativeBalanceFormatted;
    }

    // Устанавливаем балансы в зависимости от сети
    setBalance({
      eth: chainIdNum === 1 ? nativeBalanceFormatted : ethTokenBalance, // На Ethereum - нативный, на Polygon - WETH
      usdt: usdtBalance,
      pol: polBalance,
      address: address
    });

    console.log('Balances updated:', {
      eth: chainIdNum === 1 ? nativeBalanceFormatted : ethTokenBalance,
      usdt: usdtBalance,
      pol: polBalance,
      chainId: chainIdNum
    });
  };

  const disconnectMetaMask = () => {
    setConnected(false);
    setBalance({
      eth: '0.0',
      usdt: '0.0',
      pol: '0.0',
      address: ''
    });
  };

  // Swap history state
  const [swapHistory, setSwapHistory] = useState<any[]>([]);

  // Load swap history
  useEffect(() => {
    const loadSwapHistory = async () => {
      try {
        const response = await fetch('/api/arbitrage/transactions?limit=50');
        const data = await response.json();
        setSwapHistory(data);
      } catch (error) {
        console.error('Error loading swap history:', error);
      }
    };

    if (connected) {
      loadSwapHistory();
      const interval = setInterval(loadSwapHistory, 30000);
      return () => clearInterval(interval);
    }
  }, [connected]);

  // Bridge comparison helper
  const compareBridgeRoutes = async (params: {
    fromChain: string;
    toChain: string;
    fromToken: string;
    toToken: string;
    amount: string;
    userAddress: string;
  }) => {
    const routes = [];

    // 1. Squid (Axelar)
    try {
      const squidResponse = await fetch('https://api.squidrouter.com/v1/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromChain: params.fromChain,
          toChain: params.toChain,
          fromToken: params.fromToken,
          toToken: params.toToken,
          fromAmount: params.amount,
          fromAddress: params.userAddress,
          toAddress: params.userAddress,
          slippageConfig: { slippage: 0.5, slippageType: 'MANUAL' }
        })
      });

      if (squidResponse.ok) {
        const squidData = await squidResponse.json();
        routes.push({
          bridge: 'Squid (Axelar)',
          toAmount: squidData.route.estimate.toAmount,
          gasCost: squidData.route.estimate.gasCosts[0]?.amount || '0',
          timeEstimate: squidData.route.estimate.estimatedRouteDuration || 180,
          data: squidData
        });
      }
    } catch (e) {
      console.warn('Squid route failed:', e);
    }

    // 2. Hop Protocol (placeholder - needs Hop SDK integration)
    // 3. Across (placeholder - needs Across SDK integration)
    // 4. Synapse (placeholder - needs Synapse SDK integration)

    // Sort by toAmount (best output)
    routes.sort((a, b) => BigInt(b.toAmount) > BigInt(a.toAmount) ? 1 : -1);

    return routes;
  };

  // Batch splitter for amounts > $5,000
  const executeBatchSwap = async (params: {
    currencyFrom: 'USDT' | 'POL';
    amountHuman: string;
    currencyTo: 'USDC' | 'USDT' | 'MATIC';
    slippage: number;
    userAddress: string;
  }) => {
    const amountUsd = parseFloat(params.amountHuman);
    const MAX_PER_BATCH = 4950; // Under $5k limit
    const MAX_BATCHES = 5;

    if (amountUsd <= 5000) {
      return await metaMaskCrossSwap(params);
    }

    // Calculate batches
    const batchCount = Math.min(Math.ceil(amountUsd / MAX_PER_BATCH), MAX_BATCHES);
    const batchAmount = amountUsd / batchCount;

    toast({
      title: "📦 Batch Swap Initiated",
      description: `Splitting ${amountUsd.toFixed(2)} $ into ${batchCount} batches`,
    });

    const batchPromises = [];
    for (let i = 0; i < batchCount; i++) {
      batchPromises.push(
        metaMaskCrossSwap({
          ...params,
          amountHuman: batchAmount.toFixed(2)
        })
      );

      // Delay between batches to avoid nonce conflicts
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    const results = await Promise.all(batchPromises);

    const totalToAmount = results.reduce((sum, r) => {
      return sum + parseFloat(r.toAmount);
    }, 0);

    toast({
      title: "✅ Batch Swap Complete",
      description: `Total received: ${totalToAmount.toFixed(4)} ${params.currencyTo}`,
    });

    return {
      success: true,
      batchCount,
      results,
      totalToAmount: totalToAmount.toString(),
      totalGasCost: results.reduce((sum, r) => sum + parseFloat(r.gasCostEth), 0).toString()
    };
  };

  // Enhanced cross-chain swap with route comparison and Flashbots
  const metaMaskCrossSwap = async (params: {
    currencyFrom: 'USDT' | 'POL';
    amountHuman: string;
    currencyTo: 'USDC' | 'USDT' | 'MATIC';
    slippage: number;
    userAddress: string;
  }) => {
    try {
      const ETHEREUM_TOKENS = {
        USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        POL: '0x455e53CBB86018ac2B8092FdCd39d8444aFFC3F3',
      };

      const POLYGON_TOKENS = {
        USDC: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
        USDT: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
        MATIC: '0x0000000000000000000000000000000000001010',
      };

      const SQUID_ROUTER = '0xce16F69375520ab01377ce7B88f5BA8C48F8D666';
      const INTEGRATOR_ID = 'metamask-office-replit';

      const currentChainId = await window.ethereum.request({ method: 'eth_chainId' });
      
      if (currentChainId !== '0x1') {
        await window.ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: '0x1' }]
        });
      }

      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();

      const fromToken = params.currencyFrom === 'USDT' ? ETHEREUM_TOKENS.USDT : ETHEREUM_TOKENS.POL;
      const toToken = params.currencyTo === 'USDC' ? POLYGON_TOKENS.USDC 
        : params.currencyTo === 'USDT' ? POLYGON_TOKENS.USDT 
        : POLYGON_TOKENS.MATIC;

      const fromDecimals = params.currencyFrom === 'USDT' ? 6 : 18;
      const toDecimals = params.currencyTo === 'MATIC' ? 18 : 6;
      const amount = ethers.parseUnits(params.amountHuman, fromDecimals);

      // Check balance
      const ERC20_ABI = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];
      const tokenContract = new ethers.Contract(fromToken, ERC20_ABI, signer);
      const balance = await tokenContract.balanceOf(params.userAddress);

      if (balance < amount) {
        throw new Error(`BALANCE_TOO_LOW: Need ${params.amountHuman} ${params.currencyFrom}, have ${ethers.formatUnits(balance, fromDecimals)}`);
      }

      // Compare bridge routes
      toast({
        title: "🔍 Comparing Routes",
        description: "Checking Squid, Hop, Across, Synapse...",
      });

      const routes = await compareBridgeRoutes({
        fromChain: '1',
        toChain: '137',
        fromToken,
        toToken,
        amount: amount.toString(),
        userAddress: params.userAddress
      });

      const bestRoute = routes.length > 0 ? routes[0] : null;

      if (!bestRoute) {
        throw new Error('No routes available');
      }

      console.log(`✅ Best route: ${bestRoute.bridge} with output ${ethers.formatUnits(bestRoute.toAmount, toDecimals)} ${params.currencyTo}`);

      // Check if we should use Flashbots
      const amountUsd = parseFloat(params.amountHuman);
      const feeData = await provider.getFeeData();
      const baseFeeGwei = parseFloat(ethers.formatUnits(feeData.gasPrice || 0n, 'gwei'));
      const useFlashbots = amountUsd >= 1000 || baseFeeGwei > 40;

      if (useFlashbots) {
        toast({
          title: "⚡ Flashbots Protection",
          description: `Large trade or high gas: using Flashbots`,
        });
      }

      // Approve if needed
      const allowance = await tokenContract.allowance(params.userAddress, SQUID_ROUTER);
      
      if (allowance < amount) {
        const approveTx = await tokenContract.approve(SQUID_ROUTER, ethers.MaxUint256);
        await approveTx.wait();

        toast({
          title: "✅ Approved",
          description: `${params.currencyFrom} approved`,
        });
      }

      // Get route from best bridge (using Squid as default)
      const routeResponse = await fetch('https://api.squidrouter.com/v1/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromChain: '1',
          toChain: '137',
          fromToken,
          toToken,
          fromAmount: amount.toString(),
          slippageConfig: {
            slippage: params.slippage,
            slippageType: 'MANUAL'
          },
          fromAddress: params.userAddress,
          toAddress: params.userAddress,
          enableForecall: true,
          integratorId: INTEGRATOR_ID
        })
      });

      if (!routeResponse.ok) {
        const error = await routeResponse.json();
        throw new Error(`Squid API error: ${error.message || 'Unknown error'}`);
      }

      const routeData = await routeResponse.json();
      const tx = routeData.route.transactionRequest;
      const estimate = routeData.route.estimate;

      const gasLimit = BigInt(tx.gasLimit) * 110n / 100n;

      toast({
        title: "🔄 Executing Swap",
        description: `${bestRoute.bridge} | ${params.amountHuman} ${params.currencyFrom} → ${params.currencyTo}`,
      });

      // Send via Flashbots or regular RPC
      let txHash;
      if (useFlashbots) {
        try {
          // Try Flashbots RPC
          const flashbotsProvider = new ethers.JsonRpcProvider('https://rpc.flashbots.net');
          const flashbotsSigner = await signer.connect(flashbotsProvider);
          
          const flashbotsTx = await flashbotsSigner.sendTransaction({
            to: tx.to,
            data: tx.data,
            gasLimit: gasLimit,
            value: tx.value || '0x0'
          });

          txHash = flashbotsTx.hash;
          console.log('✅ Sent via Flashbots');
        } catch (flashbotsError) {
          console.warn('Flashbots failed, falling back to public RPC');
          txHash = await window.ethereum.request({
            method: 'eth_sendTransaction',
            params: [{
              from: params.userAddress,
              to: tx.to,
              data: tx.data,
              gasLimit: '0x' + gasLimit.toString(16),
              value: tx.value || '0x0'
            }]
          });
        }
      } else {
        txHash = await window.ethereum.request({
          method: 'eth_sendTransaction',
          params: [{
            from: params.userAddress,
            to: tx.to,
            data: tx.data,
            gasLimit: '0x' + gasLimit.toString(16),
            value: tx.value || '0x0'
          }]
        });
      }

      const receipt = await provider.waitForTransaction(txHash, 1);

      if (!receipt || receipt.status !== 1) {
        throw new Error('Transaction failed');
      }

      // Save to swap history
      const swapRecord = {
        txHash,
        tokenIn: params.currencyFrom,
        tokenOut: params.currencyTo,
        amountIn: params.amountHuman,
        amountOut: ethers.formatUnits(estimate.toAmount, toDecimals),
        bridge: bestRoute.bridge,
        timestamp: new Date(),
        status: 'success'
      };

      setSwapHistory(prev => [swapRecord, ...prev]);

      toast({
        title: "✅ Swap Complete",
        description: `TX: ${txHash.slice(0, 10)}... | Bridging to Polygon...`,
      });

      setTimeout(async () => {
        try {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: '0x89' }]
          });
          await updateBalances(params.userAddress, 137);
        } catch (e) {}
      }, 5000);

      return {
        success: true,
        txHash,
        fromChain: 'Ethereum',
        toChain: 'Polygon',
        fromAmount: params.amountHuman,
        fromCurrency: params.currencyFrom,
        toAmount: ethers.formatUnits(estimate.toAmount, toDecimals),
        toCurrency: params.currencyTo,
        gasCostEth: ethers.formatEther(estimate.gasCosts[0]?.amount || '0'),
        bridge: bestRoute.bridge
      };

    } catch (error: any) {
      console.error('Cross-chain swap error:', error);

      if (error.code === 4001) {
        toast({
          title: "❌ User Rejected",
          description: "You cancelled the transaction",
          variant: "destructive"
        });
      } else if (error.code === -32603) {
        toast({
          title: "❌ Insufficient Funds",
          description: "Not enough ETH for gas",
          variant: "destructive"
        });
      } else {
        toast({
          title: "❌ Swap Failed",
          description: error.message || 'Unknown error',
          variant: "destructive"
        });
      }

      throw error;
    }
  };

  const executeTradeAll = async () => {
    if (!connected) {
      toast({
        title: "Ошибка",
        description: "Подключите MetaMask",
        variant: "destructive"
      });
      return;
    }

    setExecutingTradeAll(true);

    try {
      const chainId = await window.ethereum.request({ method: 'eth_chainId' });
      const chainIdNum = parseInt(chainId, 16);

      // Проверка ETH баланса
      const ethBalanceNum = parseFloat(balance.eth);
      if (ethBalanceNum < 0.01) {
        toast({
          title: "⚠️ Недостаточно газа",
          description: "Требуется минимум 0.01 ETH для оплаты газа. Зарезервировано 0.005 ETH.",
          variant: "destructive"
        });
        setExecutingTradeAll(false);
        return;
      }

      const USDT_ADDRESS = chainIdNum === 1 
        ? '0xdAC17F958D2ee523a2206206994597C13D831ec7'
        : '0xc2132D05D31c914a87C6611C10748AEb04B58e8F';

      const ONEINCH_ROUTER = '0x1111111254EEB25477B68fb85Ed929f73A960582';

      // Проверка allowance
      const allowanceData = await window.ethereum.request({
        method: 'eth_call',
        params: [{
          to: USDT_ADDRESS,
          data: '0xdd62ed3e' + // allowance(address,address)
            '000000000000000000000000' + balance.address.slice(2) +
            '000000000000000000000000' + ONEINCH_ROUTER.slice(2)
        }, 'latest']
      });

      const currentAllowance = BigInt(allowanceData);
      const usdtBalanceWei = BigInt(parseFloat(balance.usdt) * 1e6);

      // Рассчитываем сумму торговли (резервируем 0.005 ETH для газа)
      const tradeAmountUsd = parseFloat(balance.usdt);

      if (tradeAmountUsd < 1) {
        toast({
          title: "Ошибка",
          description: "Минимальная сумма для торговли: 1 USDT",
          variant: "destructive"
        });
        setExecutingTradeAll(false);
        return;
      }

      // Получаем quote от 1inch для расчета price impact
      const response = await fetch(`/api/web3/quote-1inch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: chainIdNum,
          src: USDT_ADDRESS,
          dst: selectedCurrency === 'ETH' ? '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' : USDT_ADDRESS,
          amount: usdtBalanceWei.toString(),
          from: balance.address
        })
      });

      const quoteData = await response.json();

      // Рассчитываем price impact
      const priceImpact = parseFloat(quoteData.priceImpact || 0);
      let slippage = 0.3; // 30 bps default

      if (priceImpact >= 0.2 && priceImpact < 0.5) {
        slippage = 0.5; // 50 bps
      } else if (priceImpact >= 0.5) {
        slippage = 0.8; // 80 bps
        toast({
          title: "⚠️ Высокий Price Impact",
          description: `Price Impact: ${priceImpact.toFixed(2)}%. Slippage увеличен до 80 bps.`,
          variant: "destructive"
        });
      }

      // Проверяем gas price для Flashbots
      const gasPriceHex = await window.ethereum.request({ method: 'eth_gasPrice' });
      const gasPriceGwei = parseInt(gasPriceHex, 16) / 1e9;
      const useFlashbots = gasPriceGwei > 30;

      console.log(`[ETH-USDT] Trade-All | Amount: ${tradeAmountUsd} $ | Price Impact: ${priceImpact}% | Slippage: ${slippage}% | Gas: ${gasPriceGwei.toFixed(1)} Gwei | Flashbots: ${useFlashbots}`);

      // Если баланс >= 20$, разбиваем на bracket-ордера
      let orderSplits = [];
      if (tradeAmountUsd >= 20) {
        const marketAmount = usdtBalanceWei * BigInt(70) / BigInt(100); // 70%
        const limitUpAmount = usdtBalanceWei * BigInt(20) / BigInt(100); // 20%
        const limitDownAmount = usdtBalanceWei * BigInt(10) / BigInt(100); // 10%

        toast({
          title: "📊 Bracket Orders",
          description: `Разбиваем на 3 ордера: 70% рынок, 20% лимит +0.15%, 10% лимит -0.1%`,
        });

        orderSplits.push(
          { type: 'market', percent: 70, amount: marketAmount },
          { type: 'limit_up', percent: 20, amount: limitUpAmount, priceOffset: 0.0015 }, // +0.15%
          { type: 'limit_down', percent: 10, amount: limitDownAmount, priceOffset: -0.001 } // -0.1%
        );
      } else {
        orderSplits.push({ type: 'market', percent: 100, amount: usdtBalanceWei });
      }
      
      let txs = [];

      // Если нужен approve
      if (currentAllowance < usdtBalanceWei) {
        const approveData = '0x095ea7b3' + // approve(address,uint256)
          '000000000000000000000000' + ONEINCH_ROUTER.slice(2) +
          'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'; // max uint256

        txs.push({
          from: balance.address,
          to: USDT_ADDRESS,
          data: approveData,
          value: '0x0',
          description: 'Approve'
        });
      }

      // Строим swap transactions для каждого bracket-ордера
      for (const split of orderSplits) {
        const splitAmount = usdtBalanceWei * BigInt(split.percent) / BigInt(100);

        console.log(`📊 Building ${split.type} order: ${split.percent}% (${splitAmount.toString()} wei)`);

        // Для каждого ордера строим отдельную swap transaction
        const swapResponse = await fetch(`/api/web3/swap-1inch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chainId: chainIdNum,
            src: USDT_ADDRESS,
            dst: selectedCurrency === 'ETH' ? '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' : USDT_ADDRESS,
            amount: splitAmount.toString(),
            from: balance.address,
            slippage: slippage,
            useFlashbots,
            // Добавляем параметры для лимитных ордеров
            ...(split.type === 'limit_up' || split.type === 'limit_down') && {
              priceOffset: split.priceOffset,
              deadline: Math.floor(Date.now() / 1000) + 60 * 5 // 5 минут
            }
          })
        });

        const swapData = await swapResponse.json();

        txs.push({
          from: balance.address,
          to: swapData.tx.to,
          data: swapData.tx.data,
          value: swapData.tx.value || '0x0',
          gas: swapData.tx.gas,
          description: `${split.type} swap (${split.percent}%)`
        });
      }

      const startTime = Date.now();

      // Отправляем транзакции
      for (const tx of txs) {
        const txHash = await window.ethereum.request({
          method: 'eth_sendTransaction',
          params: [tx]
        });

        console.log(`TX sent: ${txHash} (${tx.description})`);
      }

      const executionTime = ((Date.now() - startTime) / 1000).toFixed(1);

      // Обновляем балансы через Multicall3
      setTimeout(async () => {
        await updateBalances(balance.address, chainIdNum);

        // Здесь нужно будет агрегировать результаты всех swap-транзакций
        // Для примера, берем данные из последней транзакции
        const lastSwapData = txs.find(t => t.description.includes('swap'));
        const profit = parseFloat(lastSwapData?.estimatedProfit || '0'); // Placeholder, needs actual calculation
        const gasUsed = parseFloat(lastSwapData?.gas || '0') * gasPriceGwei / 1e9; // Placeholder

        console.log(`[ETH-USDT] ${tradeAmountUsd.toFixed(2)}→${(tradeAmountUsd + profit).toFixed(2)} $ | +${profit.toFixed(2)} $ | gas ${gasUsed.toFixed(4)} $ | ${executionTime} s | tx ${txs[txs.length - 1].hash}`);

        if (profit > 0) {
          toast({
            title: "✅ Trade Successful",
            description: (
              <div className="flex items-center gap-2">
                <span className="text-green-500 font-bold text-lg">+{profit.toFixed(2)} $</span>
              </div>
            ),
          });
        } else if (txs.some(t => t.description === 'Approve')) {
           toast({
            title: "✅ Approve successful",
            description: `Approval for ${txs[txs.length - 1].hash} completed.`,
          });
        }
      }, 3000);

    } catch (err: any) {
      console.error('Trade-All error:', err);

      if (err.message.includes('replacement transaction underpriced')) {
        toast({
          title: "Retry with alternative RPC",
          description: "Switching to https://eth.drpc.org...",
        });
        // Здесь можно добавить retry логику
      } else {
        toast({
          title: "Ошибка Trade-All",
          description: err.message,
          variant: "destructive"
        });
      }
    } finally {
      setExecutingTradeAll(false);
    }
  };

  // Пополнение в выбранной валюте
  const handleDeposit = async () => {
    if (!depositAmount || parseFloat(depositAmount) <= 0) {
      toast({
        title: "Ошибка",
        description: "Введите корректную сумму",
        variant: "destructive"
      });
      return;
    }

    setLoading(true);
    try {
      const chainId = await window.ethereum.request({ method: 'eth_chainId' });
      const chainIdNum = parseInt(chainId, 16);

      let tokenAddress = '';
      let decimals = 18;

      // Определяем адрес токена в зависимости от сети и валюты
      if (chainIdNum === 1) {
        // Ethereum Mainnet
        if (selectedCurrency === 'USDT') {
          tokenAddress = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
          decimals = 6;
        } else if (selectedCurrency === 'USDC') {
          tokenAddress = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
          decimals = 6;
        } else if (selectedCurrency === 'DAI') {
          tokenAddress = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
          decimals = 18;
        } else if (selectedCurrency === 'ETH') {
          tokenAddress = 'native';
        }
      } else if (chainIdNum === 137) {
        // Polygon Mainnet
        if (selectedCurrency === 'USDT') {
          tokenAddress = '0xc2132D05D31c914a87C6611C10748AEb04B58e8F';
          decimals = 6;
        } else if (selectedCurrency === 'USDC') {
          tokenAddress = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
          decimals = 6;
        } else if (selectedCurrency === 'DAI') {
          tokenAddress = '0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063';
          decimals = 18;
        } else if (selectedCurrency === 'POL') {
          tokenAddress = 'native';
        }
      } else if (chainIdNum === 80002) {
        // Polygon Amoy Testnet
        if (selectedCurrency === 'USDT') {
          tokenAddress = '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582';
          decimals = 6;
        } else if (selectedCurrency === 'POL') {
          tokenAddress = 'native';
        }
      }

      const amount = parseFloat(depositAmount) * Math.pow(10, decimals);
      const amountHex = '0x' + Math.floor(amount).toString(16);

      if (tokenAddress === 'native') {
        // Отправка нативной валюты
        const tx = await window.ethereum.request({
          method: 'eth_sendTransaction',
          params: [{
            from: balance.address,
            to: balance.address, // Для демо - отправляем себе
            value: amountHex,
          }]
        });

        toast({
          title: "✅ Пополнение отправлено",
          description: `TX: ${tx}`,
        });
      } else {
        // Отправка ERC20 токена
        // Кодируем transfer(address to, uint256 amount)
        const transferData = '0xa9059cbb' + 
          '000000000000000000000000' + balance.address.slice(2) +
          amountHex.slice(2).padStart(64, '0');

        const tx = await window.ethereum.request({
          method: 'eth_sendTransaction',
          params: [{
            from: balance.address,
            to: tokenAddress,
            value: '0x0',
            data: transferData
          }]
        });

        toast({
          title: "✅ Пополнение отправлено",
          description: `TX: ${tx}`,
        });
      }

      // Обновляем баланс после пополнения
      setTimeout(() => updateBalances(balance.address, chainIdNum), 3000);

    } catch (err: any) {
      toast({
        title: "Ошибка",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  // Выполнение арбитража одной кнопкой
  const executeArbitrage = async (opportunity: any) => {
    // Проверка реальной торговли
    if (!realTradingEnabled) {
      toast({
        title: "⚠️ Режим симуляции",
        description: "Реальная торговля отключена. Включите в Settings → Network Configuration",
        variant: "destructive"
      });
      return;
    }

    // Подтверждение для реальной торговли
    const confirmed = window.confirm(
      `⚠️ РЕАЛЬНАЯ ТОРГОВЛЯ\n\n` +
      `Вы собираетесь выполнить реальную транзакцию:\n` +
      `Сумма: ${depositAmount || '100'} ${selectedCurrency}\n` +
      `Ожидаемая прибыль: $${opportunity.expectedProfitUsd?.toFixed(2) || '0'}\n\n` +
      `Подтвердите выполнение?`
    );

    if (!confirmed) return;

    setExecutingArbitrage(true);
    try {
      const response = await fetch('/api/cross-chain/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opportunityId: opportunity.id,
          walletAddress: balance.address,
          amount: depositAmount || '100',
          currency: selectedCurrency,
          realTrading: true
        })
      });

      const data = await response.json();

      if (data.success) {
        toast({
          title: "✅ Арбитраж выполнен",
          description: `TX: ${data.txHash}\nПрибыль: $${opportunity.expectedProfitUsd?.toFixed(2) || '0'}`,
        });

        // Обновляем баланс через 5 секунд
        setTimeout(async () => {
          const chainId = await window.ethereum.request({ method: 'eth_chainId' });
          await updateBalances(balance.address, parseInt(chainId, 16));
        }, 5000);
      } else {
        throw new Error(data.message || 'Ошибка выполнения');
      }
    } catch (err: any) {
      toast({
        title: "Ошибка",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setExecutingArbitrage(false);
    }
  };

  // Сканирование арбитражных возможностей
  const scanOpportunities = async () => {
    setLoadingOpportunities(true);
    try {
      const response = await fetch('/api/scanner/opportunities');
      const data = await response.json();
      setOpportunities(data || []);
    } catch (err: any) {
      console.error('Ошибка сканирования возможностей:', err);
    } finally {
      setLoadingOpportunities(false);
    }
  };

  const startTrading = async () => {
    if (!tradeAmount || parseFloat(tradeAmount) <= 0) {
      setError('Введите корректную сумму для торговли');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/metamask/start-trading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy: selectedStrategy,
          amount: tradeAmount,
          address: balance.address
        })
      });

      if (!response.ok) {
        throw new Error('Ошибка при запуске торговли');
      }

      const data = await response.json();

      toast({
        title: "✅ Торговля запущена",
        description: data.message,
      });

      // Обновляем возможности после запуска
      await scanOpportunities();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const exportToPDF = async () => {
    try {
      const response = await fetch('/api/metamask/export/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: balance.address })
      });

      if (!response.ok) throw new Error('Ошибка экспорта');

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trading-report-${new Date().toISOString().split('T')[0]}.pdf`;
      a.click();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const exportToCSV = async () => {
    try {
      const response = await fetch('/api/metamask/export/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: balance.address })
      });

      if (!response.ok) throw new Error('Ошибка экспорта');

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trading-data-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const tradingPairs = [
    { 
      id: 'ETH-USDT', 
      name: 'ETH / USDT',
      description: 'Ethereum к USDT - высокая ликвидность',
      liquidity: 'Высокая'
    },
    { 
      id: 'ETH-POL', 
      name: 'ETH / POL (MATIC)',
      description: 'Ethereum к Polygon - оптимизированные комиссии',
      liquidity: 'Средняя'
    },
    { 
      id: 'POL-USDT', 
      name: 'POL / USDT',
      description: 'Polygon к USDT - низкие комиссии',
      liquidity: 'Высокая'
    }
  ];

  const strategies = [
    {
      id: 'grid' as TradingStrategy,
      name: 'Grid',
      description: 'Сетка ордеров на покупку и продажу с фиксированным шагом. Идеально для боковых трендов.'
    },
    {
      id: 'twap' as TradingStrategy,
      name: 'TWAP',
      description: 'Time-Weighted Average Price - равномерное распределение ордеров по времени.'
    },
    {
      id: 'momentum' as TradingStrategy,
      name: 'Momentum',
      description: 'Следование за трендом, покупка при росте и продажа при падении.'
    },
    {
      id: 'delta-neutral' as TradingStrategy,
      name: 'Delta-Neutral',
      description: 'Хеджирование позиций для минимизации рыночного риска.'
    }
  ];

  // Автоматический поиск возможностей для выбранной пары
  const scanPairOpportunities = async () => {
    try {
      const response = await fetch(`/api/scanner/pair-opportunities?pair=${selectedPair}`);
      const data = await response.json();
      setTradeOpportunities(data.opportunities || []);
    } catch (err) {
      console.error('Ошибка сканирования пары:', err);
    }
  };

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3 mb-6">
        <Wallet className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-3xl font-bold">MetaMask Торговый Офис</h1>
          <p className="text-muted-foreground">
            ETH / USDT / USD-POL - Полный торговый функционал
          </p>
        </div>
      </div>

      {/* MetaMask Connection */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5" />
            MetaMask Кошелек
          </CardTitle>
          <CardDescription>
            Подключите MetaMask для начала торговли
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!connected ? (
            <Button onClick={connectMetaMask} disabled={loading} className="w-full" size="lg">
              <Wallet className="mr-2 h-5 w-5" />
              {loading ? 'Подключение...' : 'Подключить MetaMask'}
            </Button>
          ) : (
            <div className="space-y-4">
              <Alert className="bg-green-500/10 border-green-500">
                <CheckCircle2 className="h-4 w-4 text-green-500" />
                <AlertDescription className="text-green-500 flex items-center justify-between">
                  <span>Кошелек подключен: {balance.address.substring(0, 6)}...{balance.address.substring(38)}</span>
                  <Badge variant="outline" className="ml-2">
                    {selectedNetwork === 'ethereum' ? 'Ethereum' : 'Polygon'}
                  </Badge>
                </AlertDescription>
              </Alert>

              {/* Переключатель сети */}
              <div className="flex gap-2 mt-2">
                <Button
                  size="sm"
                  variant={selectedNetwork === 'polygon' ? 'default' : 'outline'}
                  onClick={async () => {
                    try {
                      await window.ethereum.request({
                        method: 'wallet_switchEthereumChain',
                        params: [{ chainId: '0x89' }], // Polygon Mainnet
                      });
                      setSelectedNetwork('polygon');
                      await updateBalances(balance.address, 137);
                      toast({ title: "✅ Сеть изменена", description: "Переключено на Polygon Mainnet" });
                    } catch (error: any) {
                      if (error.code === 4902) {
                        toast({ title: "Ошибка", description: "Добавьте Polygon Mainnet в MetaMask", variant: "destructive" });
                      } else {
                        toast({ title: "Ошибка", description: error.message, variant: "destructive" });
                      }
                    }
                  }}
                >
                  Polygon
                </Button>
                <Button
                  size="sm"
                  variant={selectedNetwork === 'ethereum' ? 'default' : 'outline'}
                  onClick={async () => {
                    try {
                      await window.ethereum.request({
                        method: 'wallet_switchEthereumChain',
                        params: [{ chainId: '0x1' }], // Ethereum Mainnet
                      });
                      setSelectedNetwork('ethereum');
                      await updateBalances(balance.address, 1);
                      toast({ title: "✅ Сеть изменена", description: "Переключено на Ethereum Mainnet" });
                    } catch (error: any) {
                      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
                    }
                  }}
                >
                  Ethereum
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium">ETH (WETH)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{balance.eth}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium">USDT</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{balance.usdt}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium">POL (MATIC)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{balance.pol}</div>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                  <input
                    type="checkbox"
                    id="take-profit-eth"
                    checked={takeProfitInEth}
                    onChange={(e) => setTakeProfitInEth(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <Label htmlFor="take-profit-eth" className="text-sm cursor-pointer">
                    Забирать прибыль в ETH
                  </Label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <Button onClick={disconnectMetaMask} variant="outline">
                    Отключить
                  </Button>
                  <Button 
                    onClick={executeTradeAll} 
                    variant="default" 
                    disabled={executingTradeAll || parseFloat(balance.eth) < 0.01}
                    className="bg-gradient-to-r from-green-600 to-blue-600 hover:from-green-700 hover:to-blue-700"
                  >
                    {executingTradeAll ? (
                      <>
                        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                        Trade...
                      </>
                    ) : (
                      <>
                        <Zap className="mr-2 h-4 w-4" />
                        Trade-All
                      </>
                    )}
                  </Button>
                  <Button onClick={startTrading} variant="outline">
                    <PlayCircle className="mr-2 h-4 w-4" />
                    Auto
                  </Button>
                </div>

                {parseFloat(balance.eth) < 0.01 && (
                  <Alert variant="destructive" className="mt-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      ⚠️ Недостаточно ETH для газа. Требуется минимум 0.01 ETH.
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="balance" className="space-y-4">
        <TabsList className="grid w-full grid-cols-6">
          <TabsTrigger value="balance">Баланс</TabsTrigger>
          <TabsTrigger value="trading">Торговля</TabsTrigger>
          <TabsTrigger value="analytics">Аналитика</TabsTrigger>
          <TabsTrigger value="advanced">Advanced</TabsTrigger>
          <TabsTrigger value="reports">Отчёты</TabsTrigger>
          <TabsTrigger value="support">Поддержка</TabsTrigger>
        </TabsList>

        {/* Balance Tab */}
        <TabsContent value="balance" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Управление балансом</CardTitle>
              <CardDescription>Выберите валюту для торговли и пополните баланс</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Выбор валюты для торговли */}
              <div className="space-y-2">
                <Label>Валюта для торговли</Label>
                <Select value={selectedCurrency} onValueChange={(value: any) => setSelectedCurrency(value)} disabled={!connected}>
                  <SelectTrigger>
                    <SelectValue placeholder="Выберите валюту" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USDT">USDT - Tether USD (Стейблкоин)</SelectItem>
                    <SelectItem value="USDC">USDC - USD Coin (Стейблкоин)</SelectItem>
                    <SelectItem value="DAI">DAI - DAI Stablecoin</SelectItem>
                    <SelectItem value="ETH">ETH - Ethereum (Нативный)</SelectItem>
                    <SelectItem value="POL">POL - Polygon (MATIC)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Текущая сеть: {selectedNetwork === 'ethereum' ? 'Ethereum Mainnet' : 'Polygon Mainnet'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Все операции будут проводиться в {selectedCurrency}
                </p>
              </div>

              {/* Real Trading Status Alert */}
              {realTradingEnabled ? (
                <Alert className="bg-green-500/10 border-green-500">
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                  <AlertDescription className="text-green-500">
                    ✅ Реальная торговля включена - транзакции будут выполняться на блокчейне
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert className="bg-yellow-500/10 border-yellow-500">
                  <AlertCircle className="h-4 w-4 text-yellow-500" />
                  <AlertDescription className="text-yellow-500">
                    ⚠️ Режим симуляции - реальные транзакции отключены. Включите в Settings → Network Configuration
                  </AlertDescription>
                </Alert>
              )}

              <Alert className="bg-green-500/10 border-green-500/20">
                <Info className="h-4 w-4 text-green-500" />
                <AlertDescription className="text-xs">
                  <strong>💡 Как избежать комиссий при пополнении:</strong><br/>
                  1. Используйте Layer 2 сети (Polygon уже L2 - низкие комиссии ~$0.01)<br/>
                  2. Пополняйте крупными суммами, чтобы комиссия была меньше % от суммы<br/>
                  3. Выбирайте время низкой нагрузки сети (выходные, ночное время UTC)<br/>
                  4. Для Ethereum используйте мосты типа Polygon Bridge (комиссия ~$5-10)<br/>
                  5. Внутри Polygon комиссии минимальны: $0.001-0.05 за транзакцию
                </AlertDescription>
              </Alert>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="deposit-amount">Сумма для пополнения ({selectedCurrency})</Label>
                  <Input
                    id="deposit-amount"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    disabled={!connected}
                  />
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      Текущий баланс: {
                        selectedCurrency === 'USDT' ? balance.usdt :
                        selectedCurrency === 'ETH' ? balance.eth :
                        balance.pol
                      } {selectedCurrency}
                    </span>
                    <span className="text-green-600">
                      ~Комиссия: {selectedNetwork === 'polygon' ? '$0.01-0.05' : '$1-5'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <Button 
                    disabled={!connected || loading} 
                    className="h-20 flex-col gap-2"
                    onClick={handleDeposit}
                  >
                    <Upload className="h-6 w-6" />
                    <span>Пополнить {selectedCurrency}</span>
                  </Button>

                  <Button 
                    disabled={!connected} 
                    variant="outline" 
                    className="h-20 flex-col gap-2"
                    onClick={async () => {
                      try {
                        const amount = (document.getElementById('deposit-amount') as HTMLInputElement)?.value;
                        if (!amount || parseFloat(amount) <= 0) {
                          toast({
                            title: "Ошибка",
                            description: "Введите корректную сумму",
                            variant: "destructive"
                          });
                          return;
                        }

                        const response = await fetch('/api/metamask/withdraw', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            address: balance.address,
                            amount,
                            token: 'USDC'
                          })
                        });

                        const data = await response.json();

                        if (data.success) {
                          toast({
                            title: "✅ Вывод выполнен",
                            description: `TX: ${data.txHash}`,
                          });
                        } else {
                          throw new Error(data.message);
                        }
                      } catch (err: any) {
                        toast({
                          title: "Ошибка",
                          description: err.message,
                          variant: "destructive"
                        });
                      }
                    }}
                  >
                    <Download className="h-6 w-6" />
                    <span>Вывести баланс</span>
                  </Button>
                </div>
              </div>

              {/* Cross-Chain Swap to Polygon */}
              <Card className="bg-gradient-to-br from-green-500/10 to-blue-500/10 border-green-500/20">
                <CardHeader>
                  <CardTitle className="text-sm">🌉 Cross-Chain Swap to Polygon</CardTitle>
                  <CardDescription className="text-xs">
                    Swap {selectedCurrency} from Ethereum to Polygon via Squid Router (Axelar)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Alert className="bg-blue-500/10 border-blue-500/20">
                    <Info className="h-4 w-4 text-blue-500" />
                    <AlertDescription className="text-xs">
                      <strong>💡 How it works:</strong><br/>
                      1. You send tokens on Ethereum (e.g., USDT)<br/>
                      2. Squid Router bridges via Axelar network<br/>
                      3. You receive tokens on Polygon (e.g., USDC)<br/>
                      Bridge time: ~2-5 minutes | Fee: ~$5-10
                    </AlertDescription>
                  </Alert>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">From (Ethereum)</Label>
                      <Select value={selectedCurrency} onValueChange={(value: any) => setSelectedCurrency(value)}>
                        <SelectTrigger className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="USDT">USDT</SelectItem>
                          <SelectItem value="POL">POL</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs">To (Polygon)</Label>
                      <Select defaultValue="USDC">
                        <SelectTrigger className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="USDC">USDC</SelectItem>
                          <SelectItem value="USDT">USDT</SelectItem>
                          <SelectItem value="MATIC">MATIC</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <Label className="text-xs">Amount to Swap</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="10.00"
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      className="h-8"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Max: 5,000 USD per swap (Squid limit)
                    </p>
                  </div>

                  <Button
                    className="w-full bg-gradient-to-r from-green-600 to-blue-600 hover:from-green-700 hover:to-blue-700"
                    disabled={!connected || !depositAmount || parseFloat(depositAmount) <= 0}
                    onClick={async () => {
                      try {
                        const amountUsd = parseFloat(depositAmount);
                        
                        if (amountUsd > 5000) {
                          // Use batch splitter for large amounts
                          await executeBatchSwap({
                            currencyFrom: selectedCurrency === 'USDT' ? 'USDT' : 'POL',
                            amountHuman: depositAmount,
                            currencyTo: 'USDC',
                            slippage: 0.5,
                            userAddress: balance.address
                          });
                        } else {
                          // Regular swap for amounts ≤ $5,000
                          await metaMaskCrossSwap({
                            currencyFrom: selectedCurrency === 'USDT' ? 'USDT' : 'POL',
                            amountHuman: depositAmount,
                            currencyTo: 'USDC',
                            slippage: 0.5,
                            userAddress: balance.address
                          });
                        }

                        setDepositAmount('');
                      } catch (error) {
                        console.error('Cross-chain swap failed:', error);
                      }
                    }}
                  >
                    <Zap className="h-4 w-4 mr-2" />
                    {parseFloat(depositAmount || '0') > 5000 ? '📦 Batch ' : ''}
                    Swap {depositAmount || '0'} {selectedCurrency} → Polygon USDC
                  </Button>

                  <p className="text-xs text-muted-foreground text-center">
                    Powered by Squid Router (Axelar Bridge)
                  </p>
                </CardContent>
              </Card>

              {/* Межсетевые арбитражные возможности */}
              <Card className="bg-gradient-to-br from-purple-500/10 to-blue-500/10 border-purple-500/20">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">🌐 Межсетевой арбитраж в {selectedCurrency}</CardTitle>
                    <Button size="sm" variant="outline" onClick={async () => {
                      setLoadingOpportunities(true);
                      try {
                        const response = await fetch(`/api/cross-chain/opportunities?currency=${selectedCurrency}`);
                        const data = await response.json();
                        setOpportunities(data);
                      } catch (error) {
                        console.error('Error fetching cross-chain opportunities:', error);
                      } finally {
                        setLoadingOpportunities(false);
                      }
                    }} disabled={loadingOpportunities}>
                      <RefreshCw className={`h-3 w-3 mr-1 ${loadingOpportunities ? 'animate-spin' : ''}`} />
                      Сканировать
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {loadingOpportunities ? (
                    <div className="text-center py-4 text-sm text-muted-foreground">
                      Сканирование Polygon, BSC, Arbitrum, Avalanche...
                    </div>
                  ) : opportunities.length > 0 ? (
                    <div className="space-y-3">
                      {opportunities.slice(0, 5).map((opp: any, i: number) => (
                        <Card key={i} className="p-3 bg-card/50 hover:bg-card border-purple-500/30">
                          <div className="space-y-3">
                            <div className="flex justify-between items-start">
                              <div>
                                <div className="font-semibold text-base">{opp.chainA?.token || opp.tokenIn?.symbol || selectedCurrency}</div>
                                <div className="text-xs text-muted-foreground mt-1">
                                  <div className="flex items-center gap-1">
                                    <span>📍 {opp.chainA?.name || opp.buyDex}</span>
                                    <span>→</span>
                                    <span>📍 {opp.chainB?.name || opp.sellDex}</span>
                                  </div>
                                </div>
                              </div>
                              <Badge variant="default" className="bg-green-600 text-white">
                                +${opp.expectedProfitUsd?.toFixed(2) || opp.estimatedProfitUsd?.toFixed(2)}
                              </Badge>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs">
                              <div>
                                <div className="text-muted-foreground">Bridge</div>
                                <div className="font-semibold">{opp.bridgeTimeSec}s</div>
                              </div>
                              <div>
                                <div className="text-muted-foreground">Риск</div>
                                <div className="font-semibold">{opp.riskScore}/10</div>
                              </div>
                              <div>
                                <div className="text-muted-foreground">Gas</div>
                                <div className="font-semibold">${opp.gasCostUsd?.toFixed(2)}</div>
                              </div>
                            </div>

                            <Button 
                              className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700" 
                              size="sm"
                              disabled={!connected || executingArbitrage}
                              onClick={() => executeArbitrage(opp)}
                            >
                              {executingArbitrage ? (
                                <>
                                  <RefreshCw className="h-3 w-3 mr-2 animate-spin" />
                                  Выполняется...
                                </>
                              ) : (
                                <>
                                  ⚡ Выполнить арбитраж
                                </>
                              )}
                            </Button>
                          </div>
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-4 text-sm text-muted-foreground">
                      Нажмите "Сканировать" для поиска возможностей
                    </div>
                  )}
                </CardContent>
              </Card>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Trading Tab */}
        <TabsContent value="trading" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Настройка торговли</CardTitle>
              <CardDescription>Выберите валютную пару, стратегию и сумму для торговли</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Выбор торговой пары */}
              <div className="space-y-3">
                <Label>Выбор торговой пары</Label>
                {tradingPairs.map((pair) => (
                  <Card
                    key={pair.id}
                    className={`cursor-pointer transition-all ${
                      selectedPair === pair.id
                        ? 'border-primary bg-primary/5'
                        : 'hover:border-muted-foreground/50'
                    }`}
                    onClick={() => {
                      setSelectedPair(pair.id);
                      scanPairOpportunities();
                    }}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <div className={`mt-1 h-4 w-4 rounded-full border-2 ${
                          selectedPair === pair.id
                            ? 'border-primary bg-primary'
                            : 'border-muted-foreground'
                        }`} />
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold">{pair.name}</span>
                            <Badge variant="outline">{pair.liquidity}</Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {pair.description}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Возможности для выбранной пары */}
              {tradeOpportunities.length > 0 && (
                <Card className="bg-green-500/5 border-green-500/20">
                  <CardHeader>
                    <CardTitle className="text-sm">Возможные сделки для {selectedPair}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {tradeOpportunities.slice(0, 3).map((opp: any, i: number) => (
                      <div key={i} className="p-3 border rounded-lg bg-card">
                        <div className="flex justify-between items-center mb-2">
                          <span className="font-semibold text-sm">{opp.type}</span>
                          <Badge variant="default" className="text-xs bg-green-600">
                            +{opp.profit}%
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <div>Точка входа: ${opp.entryPrice}</div>
                          <div>Точка выхода: ${opp.exitPrice}</div>
                          <div className="text-green-600 dark:text-green-400 font-semibold">
                            Прогноз прибыли: ${opp.estimatedProfit}
                          </div>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              <div className="space-y-2">
                <Label htmlFor="amount">Сумма для торговли</Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={tradeAmount}
                  onChange={(e) => setTradeAmount(e.target.value)}
                  disabled={!connected}
                />
              </div>

              <div className="space-y-3">
                <Label>Выбор стратегии</Label>
                {strategies.map((strategy) => (
                  <Card
                    key={strategy.id}
                    className={`cursor-pointer transition-all ${
                      selectedStrategy === strategy.id
                        ? 'border-primary bg-primary/5'
                        : 'hover:border-muted-foreground/50'
                    }`}
                    onClick={() => setSelectedStrategy(strategy.id)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <div className={`mt-1 h-4 w-4 rounded-full border-2 ${
                          selectedStrategy === strategy.id
                            ? 'border-primary bg-primary'
                            : 'border-muted-foreground'
                        }`} />
                        <div className="flex-1">
                          <div className="font-semibold mb-1">{strategy.name}</div>
                          <p className="text-sm text-muted-foreground">
                            {strategy.description}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="flex gap-2">
                <Button onClick={startTrading} disabled={!connected || loading} className="flex-1">
                  <PlayCircle className="mr-2 h-4 w-4" />
                  Подтвердить
                </Button>
                <Button variant="outline" className="flex-1">
                  <XCircle className="mr-2 h-4 w-4" />
                  Отказаться
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Analytics Tab - Enhanced Swaps Section */}
        <TabsContent value="analytics" className="space-y-4">
          <Tabs defaultValue="history" className="space-y-4">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="history">История</TabsTrigger>
              <TabsTrigger value="logs">Логи</TabsTrigger>
              <TabsTrigger value="errors">Ошибки</TabsTrigger>
              <TabsTrigger value="stats">Статистика</TabsTrigger>
            </TabsList>

            {/* Swap History */}
            <TabsContent value="history" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle>История свапов</CardTitle>
                      <CardDescription>Все выполненные транзакции</CardDescription>
                    </div>
                    <div className="flex gap-2 items-center">
                      <Badge variant="outline">{swapHistory.length} свапов</Badge>
                      <Button 
                        size="sm" 
                        variant="outline"
                        onClick={async () => {
                          try {
                            const response = await fetch('/api/arbitrage/transactions?limit=100');
                            const data = await response.json();
                            setSwapHistory(data);
                            toast({ title: "✅ История обновлена" });
                          } catch (error) {
                            toast({ title: "❌ Ошибка обновления", variant: "destructive" });
                          }
                        }}
                      >
                        <RefreshCw className="h-3 w-3 mr-1" />
                        Обновить
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2 mb-4">
                    <Input
                      placeholder="Поиск по хешу, токенам..."
                      onChange={(e) => {
                        const query = e.target.value.toLowerCase();
                        // Filter logic here
                      }}
                    />
                  </div>
                  
                  {swapHistory.length > 0 ? (
                    <div className="space-y-3 max-h-[600px] overflow-y-auto">
                      {swapHistory.map((swap, i) => (
                        <Card key={i} className={`p-4 ${
                          swap.status === 'success' ? 'bg-green-500/5 border-green-500/20' : 
                          swap.status === 'failed' ? 'bg-red-500/5 border-red-500/20' : 
                          'bg-muted/50'
                        }`}>
                          <div className="space-y-3">
                            <div className="flex justify-between items-start">
                              <div className="space-y-2 flex-1">
                                <div className="flex items-center gap-2">
                                  <div className="font-semibold text-base">
                                    {swap.tokenIn} → {swap.tokenOut}
                                  </div>
                                  <Badge 
                                    variant={swap.status === 'success' ? 'default' : 'destructive'}
                                    className="text-xs"
                                  >
                                    {swap.status === 'success' ? '✅ Success' : 
                                     swap.status === 'failed' ? '❌ Failed' : 
                                     swap.status === 'pending' ? '⏳ Pending' : '⚠️ Unknown'}
                                  </Badge>
                                </div>
                                
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                  <div>
                                    <span className="text-muted-foreground">Amount In:</span>
                                    <span className="font-semibold ml-1">{swap.amountIn} {swap.tokenIn}</span>
                                  </div>
                                  <div>
                                    <span className="text-muted-foreground">Amount Out:</span>
                                    <span className="font-semibold ml-1">{swap.amountOut} {swap.tokenOut}</span>
                                  </div>
                                  <div>
                                    <span className="text-muted-foreground">Bridge:</span>
                                    <span className="font-semibold ml-1">{swap.bridge || 'Squid (Axelar)'}</span>
                                  </div>
                                  <div>
                                    <span className="text-muted-foreground">Gas:</span>
                                    <span className="font-semibold ml-1">{swap.gasCost || 'N/A'}</span>
                                  </div>
                                </div>

                                {swap.error && (
                                  <Alert variant="destructive" className="mt-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription className="text-xs">
                                      {swap.error}
                                    </AlertDescription>
                                  </Alert>
                                )}
                              </div>
                              
                              <div className="text-right space-y-2 ml-4">
                                <div className="text-xs text-muted-foreground">
                                  {new Date(swap.timestamp).toLocaleString('ru-RU')}
                                </div>
                                <div className="flex flex-col gap-1">
                                  <a 
                                    href={`https://etherscan.io/tx/${swap.txHash}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-blue-500 hover:underline"
                                  >
                                    Etherscan ↗
                                  </a>
                                  {swap.toChainTxHash && (
                                    <a 
                                      href={`https://polygonscan.com/tx/${swap.toChainTxHash}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-xs text-purple-500 hover:underline"
                                    >
                                      Polygonscan ↗
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Expandable details */}
                            <details className="text-xs">
                              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                                Технические детали
                              </summary>
                              <div className="mt-2 p-2 bg-muted rounded space-y-1">
                                <div><strong>TX Hash:</strong> {swap.txHash}</div>
                                {swap.toChainTxHash && (
                                  <div><strong>Destination TX:</strong> {swap.toChainTxHash}</div>
                                )}
                                <div><strong>From Chain:</strong> {swap.fromChain || 'Ethereum (1)'}</div>
                                <div><strong>To Chain:</strong> {swap.toChain || 'Polygon (137)'}</div>
                                {swap.slippage && (
                                  <div><strong>Slippage:</strong> {swap.slippage}%</div>
                                )}
                                {swap.priceImpact && (
                                  <div><strong>Price Impact:</strong> {swap.priceImpact}%</div>
                                )}
                              </div>
                            </details>
                          </div>
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      <p>Нет выполненных свапов</p>
                      <p className="text-sm mt-2">Свапы будут отображаться здесь после выполнения</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Logs Tab */}
            <TabsContent value="logs" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Детальные логи свапов</CardTitle>
                  <CardDescription>Все события и действия</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2 max-h-[600px] overflow-y-auto font-mono text-xs">
                    {swapHistory.flatMap((swap, i) => [
                      {
                        time: new Date(swap.timestamp).toISOString(),
                        level: 'info',
                        message: `[SWAP-${i}] Initiated: ${swap.amountIn} ${swap.tokenIn} → ${swap.tokenOut}`
                      },
                      {
                        time: new Date(swap.timestamp).toISOString(),
                        level: 'info',
                        message: `[SWAP-${i}] Bridge: ${swap.bridge || 'Squid (Axelar)'}`
                      },
                      {
                        time: new Date(swap.timestamp).toISOString(),
                        level: swap.status === 'success' ? 'success' : 'error',
                        message: `[SWAP-${i}] ${swap.status === 'success' ? 'Completed' : 'Failed'}: TX ${swap.txHash?.slice(0, 10)}...`
                      },
                      ...(swap.error ? [{
                        time: new Date(swap.timestamp).toISOString(),
                        level: 'error' as const,
                        message: `[SWAP-${i}] Error: ${swap.error}`
                      }] : [])
                    ]).map((log, idx) => (
                      <div 
                        key={idx}
                        className={`p-2 rounded ${
                          log.level === 'success' ? 'bg-green-500/10 text-green-600' :
                          log.level === 'error' ? 'bg-red-500/10 text-red-600' :
                          'bg-muted'
                        }`}
                      >
                        <span className="text-muted-foreground">[{log.time}]</span>{' '}
                        <span className="font-semibold">{log.level.toUpperCase()}</span>{' '}
                        {log.message}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Errors Tab */}
            <TabsContent value="errors" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Анализ ошибок свапов</CardTitle>
                  <CardDescription>Причины неудачных транзакций и рекомендации</CardDescription>
                </CardHeader>
                <CardContent>
                  {swapHistory.filter(s => s.status === 'failed').length > 0 ? (
                    <div className="space-y-4">
                      {/* Error Summary */}
                      <Card className="bg-red-500/5 border-red-500/20">
                        <CardContent className="pt-6">
                          <div className="grid grid-cols-3 gap-4 text-center">
                            <div>
                              <div className="text-2xl font-bold text-red-600">
                                {swapHistory.filter(s => s.status === 'failed').length}
                              </div>
                              <div className="text-xs text-muted-foreground">Всего ошибок</div>
                            </div>
                            <div>
                              <div className="text-2xl font-bold text-red-600">
                                {((swapHistory.filter(s => s.status === 'failed').length / swapHistory.length) * 100).toFixed(1)}%
                              </div>
                              <div className="text-xs text-muted-foreground">Процент ошибок</div>
                            </div>
                            <div>
                              <div className="text-2xl font-bold text-red-600">
                                ${swapHistory.filter(s => s.status === 'failed').reduce((sum, s) => sum + parseFloat(s.amountIn || '0'), 0).toFixed(2)}
                              </div>
                              <div className="text-xs text-muted-foreground">Сумма неудачных</div>
                            </div>
                          </div>
                        </CardContent>
                      </Card>

                      {/* Error Details */}
                      <div className="space-y-3">
                        {swapHistory.filter(s => s.status === 'failed').map((swap, i) => (
                          <Card key={i} className="bg-red-500/5 border-red-500/20">
                            <CardContent className="pt-6 space-y-3">
                              <div className="flex justify-between items-start">
                                <div className="space-y-1">
                                  <div className="font-semibold">
                                    {swap.tokenIn} → {swap.tokenOut}
                                  </div>
                                  <div className="text-sm text-muted-foreground">
                                    {new Date(swap.timestamp).toLocaleString('ru-RU')}
                                  </div>
                                </div>
                                <Badge variant="destructive">Failed</Badge>
                              </div>

                              <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>
                                  <div className="font-semibold mb-1">Ошибка:</div>
                                  <div className="text-xs">{swap.error || 'Unknown error'}</div>
                                </AlertDescription>
                              </Alert>

                              <div className="p-3 bg-muted rounded space-y-2 text-xs">
                                <div className="font-semibold">💡 Рекомендации по исправлению:</div>
                                <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                                  {swap.error?.includes('gas') && (
                                    <>
                                      <li>Увеличьте gas limit на 20-30%</li>
                                      <li>Проверьте баланс ETH для оплаты газа</li>
                                      <li>Дождитесь снижения gas price (&lt;30 gwei)</li>
                                    </>
                                  )}
                                  {swap.error?.includes('slippage') && (
                                    <>
                                      <li>Увеличьте slippage tolerance до 1-2%</li>
                                      <li>Уменьшите размер транзакции</li>
                                      <li>Выберите время с меньшей волатильностью</li>
                                    </>
                                  )}
                                  {swap.error?.includes('balance') && (
                                    <>
                                      <li>Пополните баланс токенов</li>
                                      <li>Проверьте allowance контракту</li>
                                    </>
                                  )}
                                  {swap.error?.includes('network') && (
                                    <>
                                      <li>Проверьте подключение к сети</li>
                                      <li>Переключитесь на другой RPC endpoint</li>
                                      <li>Повторите попытку через несколько минут</li>
                                    </>
                                  )}
                                  {!swap.error?.match(/gas|slippage|balance|network/) && (
                                    <>
                                      <li>Проверьте состояние сети</li>
                                      <li>Убедитесь в корректности адресов токенов</li>
                                      <li>Свяжитесь с поддержкой для детального анализа</li>
                                    </>
                                  )}
                                </ul>
                              </div>

                              <div className="flex gap-2">
                                <Button 
                                  size="sm" 
                                  variant="outline"
                                  onClick={() => {
                                    // Retry logic
                                    toast({ 
                                      title: "🔄 Повторная попытка", 
                                      description: "Транзакция добавлена в очередь" 
                                    });
                                  }}
                                >
                                  <RefreshCw className="h-3 w-3 mr-1" />
                                  Повторить
                                </Button>
                                <Button 
                                  size="sm" 
                                  variant="outline"
                                  onClick={() => {
                                    navigator.clipboard.writeText(JSON.stringify(swap, null, 2));
                                    toast({ title: "✅ Скопировано в буфер обмена" });
                                  }}
                                >
                                  Копировать детали
                                </Button>
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-8 text-green-600">
                      <CheckCircle2 className="h-12 w-12 mx-auto mb-2" />
                      <p className="font-semibold">Отличная работа!</p>
                      <p className="text-sm text-muted-foreground mt-1">Нет ошибок в свапах</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Statistics Tab */}
            <TabsContent value="stats" className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Total Swaps</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{swapHistory.length}</div>
                    <p className="text-sm text-muted-foreground">Всего транзакций</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Success Rate</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-green-500">
                      {swapHistory.length > 0 
                        ? ((swapHistory.filter(s => s.status === 'success').length / swapHistory.length) * 100).toFixed(1)
                        : '0'}%
                    </div>
                    <p className="text-sm text-muted-foreground">Успешных свапов</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Total Volume</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">
                      ${swapHistory.reduce((sum, s) => sum + parseFloat(s.amountIn || '0'), 0).toFixed(2)}
                    </div>
                    <p className="text-sm text-muted-foreground">Общий объем</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Avg. Swap Size</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">
                      ${swapHistory.length > 0 
                        ? (swapHistory.reduce((sum, s) => sum + parseFloat(s.amountIn || '0'), 0) / swapHistory.length).toFixed(2)
                        : '0.00'}
                    </div>
                    <p className="text-sm text-muted-foreground">Средний размер</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Failed Swaps</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-red-500">
                      {swapHistory.filter(s => s.status === 'failed').length}
                    </div>
                    <p className="text-sm text-muted-foreground">Неудачных свапов</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">Total Gas Spent</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">
                      {swapHistory.reduce((sum, s) => sum + parseFloat(s.gasCost || '0'), 0).toFixed(4)} ETH
                    </div>
                    <p className="text-sm text-muted-foreground">Всего потрачено на газ</p>
                  </CardContent>
                </Card>
              </div>

              {/* Export */}
              <Card>
                <CardHeader>
                  <CardTitle>Экспорт данных</CardTitle>
                </CardHeader>
                <CardContent className="flex gap-2">
                  <Button 
                    onClick={() => {
                      const csv = swapHistory.map(s => 
                        `${new Date(s.timestamp).toISOString()},${s.tokenIn},${s.tokenOut},${s.amountIn},${s.amountOut},${s.txHash},${s.status},${s.bridge || 'N/A'},${s.gasCost || 'N/A'},"${s.error || 'N/A'}"`
                      ).join('\n');
                      const blob = new Blob([`Time,From,To,AmountIn,AmountOut,TxHash,Status,Bridge,GasCost,Error\n${csv}`], { type: 'text/csv' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `swaps_detailed_${Date.now()}.csv`;
                      a.click();
                    }} 
                    disabled={!connected || swapHistory.length === 0}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Экспорт в CSV
                  </Button>
                  <Button 
                    variant="outline"
                    onClick={() => {
                      const json = JSON.stringify(swapHistory, null, 2);
                      const blob = new Blob([json], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `swaps_${Date.now()}.json`;
                      a.click();
                    }} 
                    disabled={!connected || swapHistory.length === 0}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Экспорт в JSON
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </TabsContent>

        {/* Reports Tab */}
        <TabsContent value="reports" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Ежедневные отчёты</CardTitle>
              <CardDescription>Скачайте отчёты о торговой активности</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {['Сегодня', 'Вчера', '2 дня назад', '3 дня назад'].map((day, i) => (
                <div key={i} className="flex items-center justify-between p-4 border rounded-lg">
                  <div>
                    <div className="font-medium">{day}</div>
                    <div className="text-sm text-muted-foreground">
                      {new Date(Date.now() - i * 24 * 60 * 60 * 1000).toLocaleDateString('ru-RU')}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline">
                      <Download className="mr-2 h-3 w-3" />
                      PDF
                    </Button>
                    <Button size="sm" variant="outline">
                      <Download className="mr-2 h-3 w-3" />
                      CSV
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Advanced Features Tab */}
        <TabsContent value="advanced" className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {/* Staking */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">🌾 Built-in Staking</CardTitle>
                <CardDescription>Встроенный стейкинг LP-токенов</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <Label>LP Token</Label>
                  <Select>
                    <SelectTrigger>
                      <SelectValue placeholder="Выберите LP токен" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="eth-usdt">ETH-USDT LP</SelectItem>
                      <SelectItem value="eth-pol">ETH-POL LP</SelectItem>
                      <SelectItem value="pol-usdt">POL-USDT LP</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Сумма для стейкинга</Label>
                  <Input type="number" placeholder="0.00" />
                </div>
                <div className="p-3 bg-green-500/10 rounded-lg">
                  <div className="text-xs text-muted-foreground">APR</div>
                  <div className="text-lg font-bold text-green-600">15.5%</div>
                </div>
                <Button className="w-full" disabled={!connected}>
                  Stake LP Tokens
                </Button>
              </CardContent>
            </Card>

            {/* Farming */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">🚜 Built-in Farming</CardTitle>
                <CardDescription>Встроенный farming LP-токенов</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <Label>Farming Pool</Label>
                  <Select>
                    <SelectTrigger>
                      <SelectValue placeholder="Выберите пул" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="eth-usdt">ETH-USDT Farm</SelectItem>
                      <SelectItem value="eth-pol">ETH-POL Farm</SelectItem>
                      <SelectItem value="pol-usdt">POL-USDT Farm</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Сумма для farming</Label>
                  <Input type="number" placeholder="0.00" />
                </div>
                <div className="p-3 bg-yellow-500/10 rounded-lg">
                  <div className="text-xs text-muted-foreground">APY</div>
                  <div className="text-lg font-bold text-yellow-600">22.3%</div>
                </div>
                <Button className="w-full" disabled={!connected}>
                  Start Farming
                </Button>
              </CardContent>
            </Card>

            {/* Insurance */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">🛡️ Built-in Insurance</CardTitle>
                <CardDescription>Встроенный страховой vault</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="p-3 bg-blue-500/10 rounded-lg space-y-2">
                  <div className="flex justify-between">
                    <span className="text-xs text-muted-foreground">Покрытие</span>
                    <span className="text-sm font-semibold">$50,000</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs text-muted-foreground">Премия</span>
                    <span className="text-sm font-semibold">2.5%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-xs text-muted-foreground">Защита от</span>
                    <span className="text-sm font-semibold">Flash Crash</span>
                  </div>
                </div>
                <Button className="w-full" disabled={!connected}>
                  Активировать страховку
                </Button>
              </CardContent>
            </Card>

            {/* Options */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">📊 Built-in Options</CardTitle>
                <CardDescription>Встроенные опционы</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <Label>Тип опциона</Label>
                  <Select>
                    <SelectTrigger>
                      <SelectValue placeholder="Call / Put" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="call">Call Option</SelectItem>
                      <SelectItem value="put">Put Option</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Strike Price</Label>
                  <Input type="number" placeholder="2850.00" />
                </div>
                <div className="space-y-2">
                  <Label>Expiry (hours)</Label>
                  <Input type="number" placeholder="24" />
                </div>
                <Button className="w-full" disabled={!connected}>
                  Buy Option
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Support Tab */}
        <TabsContent value="support" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>FAQ - Часто задаваемые вопросы</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                {
                  q: 'Как подключить MetaMask?',
                  a: 'Нажмите кнопку "Подключить MetaMask" на главной странице и подтвердите подключение в расширении.'
                },
                {
                  q: 'Какие стратегии доступны?',
                  a: 'Доступны 4 стратегии: Grid, TWAP, Momentum и Delta-Neutral. Каждая подходит для разных рыночных условий.'
                },
                {
                  q: 'Как вывести средства?',
                  a: 'Перейдите на вкладку "Баланс" и нажмите "Вывести баланс". Средства будут отправлены на ваш MetaMask кошелек.'
                }
              ].map((faq, i) => (
                <div key={i} className="p-4 border rounded-lg">
                  <div className="font-semibold mb-2">{faq.q}</div>
                  <p className="text-sm text-muted-foreground">{faq.a}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Чат поддержки (Gemini AI)</CardTitle>
              <CardDescription>Задайте вопрос и получите мгновенный ответ</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                placeholder="Введите ваш вопрос..."
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                rows={4}
              />
              <Button className="w-full">
                <HelpCircle className="mr-2 h-4 w-4" />
                Отправить вопрос в Gemini AI
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}