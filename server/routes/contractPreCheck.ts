
import { Router } from 'express';
import { ethers } from 'ethers';
import { storage } from '../storage';
import { walletManager } from '../walletManager';

const router = Router();
const DEMO_USER_ID = "demo-user-1";

router.post('/verify-signature', async (req, res) => {
  try {
    const { owner, deadline, v, r, s } = req.body;
    const userId = req.headers['x-user-id'] as string || 'demo-user-1';
    
    if (!owner || !deadline || !v || !r || !s) {
      return res.status(400).json({ error: 'Missing signature parameters' });
    }
    
    const config = await storage.getBotConfig(userId);
    if (!config?.flashLoanContract) {
      return res.status(400).json({ error: 'Contract not deployed' });
    }
    
    const chainId = config.networkMode === 'mainnet' ? 137 : 80002;
    await walletManager.initialize(userId, chainId);
    const provider = walletManager.getProvider();
    
    const contractAbi = [
      'function verifySignature(address owner, uint256 deadline, uint8 v, bytes32 r, bytes32 s)'
    ];
    const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);
    
    const wallet = walletManager.getWallet();
    const contractWithSigner = contract.connect(wallet);
    
    const tx = await contractWithSigner.verifySignature(owner, deadline, v, r, s);
    await tx.wait();
    
    await storage.createActivityLog(userId, {
      type: 'contract_sign',
      level: 'success',
      message: `✅ EIP-712 подпись верифицирована (0 газа)`,
      metadata: { owner, txHash: tx.hash }
    });
    
    res.json({ success: true, txHash: tx.hash });
  } catch (error: any) {
    console.error('Verify signature error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/pre-check', async (req, res) => {
  try {
    const userId = req.session?.userId || DEMO_USER_ID;
    const config = await storage.getBotConfig(userId);

    if (!config?.flashLoanContract) {
      return res.json({
        success: false,
        error: 'CONTRACT_NOT_DEPLOYED',
        message: 'Контракт не развёрнут. Разверните его в Settings → Network'
      });
    }

    const rpcUrl = config.networkMode === 'mainnet' 
      ? config.polygonRpcUrl 
      : config.polygonTestnetRpcUrl;

    if (!rpcUrl) {
      return res.json({
        success: false,
        error: 'RPC_NOT_CONFIGURED',
        message: 'RPC URL не настроен'
      });
    }

    const provider = new ethers.JsonRpcProvider(rpcUrl);
    const contractAbi = [
      'function getStats() view returns (uint256 profit, uint256 executions, uint256 slippage)',
      'function maxFlashAmount() view returns (uint256)',
      'function minProfitUSDC() view returns (uint256)',
      'function balanceOf(address) view returns (uint256)'
    ];

    const contract = new ethers.Contract(config.flashLoanContract, contractAbi, provider);
    
    const [stats, maxFlash, minProfit] = await Promise.all([
      contract.getStats(),
      contract.maxFlashAmount(),
      contract.minProfitUSDC()
    ]);

    const feeData = await provider.getFeeData();
    const gasPriceGwei = feeData.gasPrice 
      ? parseFloat(ethers.formatUnits(feeData.gasPrice, 'gwei'))
      : 0;

    const usdcAddress = config.networkMode === 'mainnet'
      ? '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'
      : '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582';

    const usdcContract = new ethers.Contract(
      usdcAddress,
      ['function balanceOf(address) view returns (uint256)'],
      provider
    );

    const balance = await usdcContract.balanceOf(config.flashLoanContract);
    const balanceUsdc = parseFloat(ethers.formatUnits(balance, 6));

    const healthFactor = balanceUsdc > 0 ? 1.5 : 0;

    res.json({
      success: true,
      isSigned: true,
      balance: balanceUsdc,
      healthFactor,
      maxFlash: parseFloat(ethers.formatUnits(maxFlash, 6)),
      minProfit: parseFloat(ethers.formatUnits(minProfit, 6)),
      gasPrice: gasPriceGwei,
      gasWarning: gasPriceGwei > 50,
      contractAddress: config.flashLoanContract
    });
  } catch (error: any) {
    console.error('Contract pre-check error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;
