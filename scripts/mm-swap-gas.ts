import { ethers } from 'ethers';
import axios from 'axios';

const ONE_INCH_API_V5 = 'https://api.1inch.dev/swap/v5.2/1';
const SLIPPAGE_PERCENT = 1; // 1% slippage
const GAS_BUFFER_PERCENT = 20; // +20% gas buffer

// Token addresses on Ethereum mainnet
const USDT_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const POL_ADDRESS = '0x455e53CBB86018Ac2B8092FdCd39d8444aFFC3F6';
const ETH_ADDRESS = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'; // Native ETH

interface SwapParams {
  src: string;
  dst: string;
  amount: string;
  from: string;
  slippage: number;
  disableEstimate: boolean;
}

async function getQuote(
  tokenIn: string,
  tokenOut: string,
  amount: string
): Promise<any> {
  try {
    const url = `${ONE_INCH_API_V5}/quote`;
    const params = {
      src: tokenIn,
      dst: tokenOut,
      amount: amount,
    };
    
    const response = await axios.get(url, { params });
    return response.data;
  } catch (error: any) {
    console.error('Error getting quote:', error.response?.data || error.message);
    throw error;
  }
}

async function getSwapData(
  params: SwapParams,
  apiKey?: string
): Promise<any> {
  try {
    const url = `${ONE_INCH_API_V5}/swap`;
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    
    const response = await axios.get(url, {
      params,
      headers
    });
    
    return response.data;
  } catch (error: any) {
    console.error('Error getting swap data:', error.response?.data || error.message);
    throw error;
  }
}

async function approveToken(
  wallet: ethers.Wallet,
  tokenAddress: string,
  spenderAddress: string,
  amount: bigint
): Promise<void> {
  console.log(`Approving ${tokenAddress} for spender ${spenderAddress}...`);
  
  const erc20ABI = [
    'function approve(address spender, uint256 amount) external returns (bool)',
    'function allowance(address owner, address spender) view returns (uint256)'
  ];
  
  const tokenContract = new ethers.Contract(tokenAddress, erc20ABI, wallet);
  
  // Check current allowance
  const currentAllowance = await tokenContract.allowance(wallet.address, spenderAddress);
  
  if (currentAllowance >= amount) {
    console.log('✅ Sufficient allowance already exists');
    return;
  }
  
  // Approve
  const approveTx = await tokenContract.approve(spenderAddress, amount);
  console.log(`Approval tx hash: ${approveTx.hash}`);
  await approveTx.wait();
  console.log('✅ Approval confirmed');
}

async function swapToken(
  wallet: ethers.Wallet,
  tokenInAddress: string,
  tokenOutAddress: string,
  amountIn: bigint,
  minReturn: bigint
): Promise<string> {
  console.log(`\n=== Swapping ${ethers.formatUnits(amountIn, 6)} tokens ===`);
  
  // Get quote first
  const quote = await getQuote(
    tokenInAddress,
    tokenOutAddress,
    amountIn.toString()
  );
  
  console.log(`Expected output: ${ethers.formatEther(quote.toAmount)} ETH`);
  
  // Check if quote meets minimum return
  const quoteAmount = BigInt(quote.toAmount);
  if (quoteAmount < minReturn) {
    throw new Error(`Quote ${ethers.formatEther(quoteAmount)} is below minimum ${ethers.formatEther(minReturn)}`);
  }
  
  // Get 1inch router address from quote
  const routerAddress = '0x1111111254EEB25477B68fb85Ed929f73A960582'; // 1inch v5 router
  
  // Approve token if not ETH
  if (tokenInAddress.toLowerCase() !== ETH_ADDRESS.toLowerCase()) {
    await approveToken(wallet, tokenInAddress, routerAddress, amountIn);
  }
  
  // Get swap transaction data
  const swapParams: SwapParams = {
    src: tokenInAddress,
    dst: tokenOutAddress,
    amount: amountIn.toString(),
    from: wallet.address,
    slippage: SLIPPAGE_PERCENT,
    disableEstimate: false
  };
  
  const swapData = await getSwapData(swapParams);
  
  // Estimate gas and add buffer
  const estimatedGas = BigInt(swapData.tx.gas);
  const gasLimit = (estimatedGas * BigInt(100 + GAS_BUFFER_PERCENT)) / BigInt(100);
  
  console.log(`Gas estimate: ${estimatedGas.toString()}`);
  console.log(`Gas limit (with ${GAS_BUFFER_PERCENT}% buffer): ${gasLimit.toString()}`);
  
  // Prepare transaction (EIP-1559)
  const tx = {
    to: swapData.tx.to,
    data: swapData.tx.data,
    value: swapData.tx.value || '0',
    gasLimit: gasLimit,
    type: 2 // EIP-1559
  };
  
  console.log('Sending swap transaction...');
  const txResponse = await wallet.sendTransaction(tx);
  console.log(`Swap tx hash: ${txResponse.hash}`);
  
  const receipt = await txResponse.wait();
  console.log(`✅ Swap confirmed in block ${receipt?.blockNumber}`);
  
  return txResponse.hash;
}

async function main() {
  // Load environment variables
  const privateKey = process.env.PRIVATE_KEY;
  const rpcUrl = process.env.ETH_RPC_URL;
  const oneInchApiKey = process.env.ONE_INCH_API_KEY;
  
  if (!privateKey || !rpcUrl) {
    throw new Error('PRIVATE_KEY and ETH_RPC_URL must be set in .env');
  }
  
  // Hide private key in logs
  console.log('PRIVATE_KEY: ***');
  console.log(`RPC_URL: ${rpcUrl.substring(0, 40)}...`);
  
  // Setup provider and wallet
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(privateKey, provider);
  
  console.log(`\n=== Wallet Address: ${wallet.address} ===\n`);
  
  // Get initial ETH balance
  const initialEthBalance = await provider.getBalance(wallet.address);
  console.log(`Initial ETH balance: ${ethers.formatEther(initialEthBalance)} ETH`);
  
  // USDT contract (6 decimals)
  const usdtABI = [
    'function balanceOf(address) view returns (uint256)',
    'function decimals() view returns (uint8)'
  ];
  const usdtContract = new ethers.Contract(USDT_ADDRESS, usdtABI, provider);
  
  // POL contract (18 decimals)
  const polContract = new ethers.Contract(POL_ADDRESS, usdtABI, provider);
  
  // Get token balances
  const usdtBalance = await usdtContract.balanceOf(wallet.address);
  const polBalance = await polContract.balanceOf(wallet.address);
  
  console.log(`USDT balance: ${ethers.formatUnits(usdtBalance, 6)} USDT`);
  console.log(`POL balance: ${ethers.formatUnits(polBalance, 18)} POL`);
  
  // Calculate amounts to sell
  const usdtToSell = (usdtBalance * BigInt(95)) / BigInt(100); // 95% of USDT
  const polToSell = polBalance; // 100% of POL
  
  console.log(`\n=== Selling 95% USDT and 100% POL ===`);
  console.log(`USDT to sell: ${ethers.formatUnits(usdtToSell, 6)} USDT`);
  console.log(`POL to sell: ${ethers.formatUnits(polToSell, 18)} POL`);
  
  // Minimum return: 99% of expected (1% slippage)
  const minReturnPercent = 99;
  
  try {
    // Swap USDT to ETH if balance > 0
    if (usdtToSell > 0n) {
      console.log('\n--- Swapping USDT → ETH ---');
      const usdtQuote = await getQuote(USDT_ADDRESS, ETH_ADDRESS, usdtToSell.toString());
      const usdtMinReturn = (BigInt(usdtQuote.toAmount) * BigInt(minReturnPercent)) / BigInt(100);
      
      await swapToken(wallet, USDT_ADDRESS, ETH_ADDRESS, usdtToSell, usdtMinReturn);
    } else {
      console.log('\n⚠️  No USDT to swap');
    }
    
    // Swap POL to ETH if balance > 0
    if (polToSell > 0n) {
      console.log('\n--- Swapping POL → ETH ---');
      const polQuote = await getQuote(POL_ADDRESS, ETH_ADDRESS, polToSell.toString());
      const polMinReturn = (BigInt(polQuote.toAmount) * BigInt(minReturnPercent)) / BigInt(100);
      
      await swapToken(wallet, POL_ADDRESS, ETH_ADDRESS, polToSell, polMinReturn);
    } else {
      console.log('\n⚠️  No POL to swap');
    }
    
    // Check final ETH balance
    const finalEthBalance = await provider.getBalance(wallet.address);
    const ethGained = finalEthBalance - initialEthBalance;
    
    console.log(`\n=== FINAL RESULTS ===`);
    console.log(`Initial ETH: ${ethers.formatEther(initialEthBalance)} ETH`);
    console.log(`Final ETH: ${ethers.formatEther(finalEthBalance)} ETH`);
    console.log(`ETH gained: ${ethers.formatEther(ethGained)} ETH`);
    
    if (finalEthBalance < ethers.parseEther('0.05')) {
      console.warn(`\n⚠️  WARNING: ETH balance (${ethers.formatEther(finalEthBalance)}) is below 0.05 ETH!`);
      console.warn('Insufficient ETH for gas fees. Please add more ETH.');
      process.exit(1);
    } else {
      console.log(`\n✅ SUCCESS: ETH balance is sufficient for gas operations`);
    }
    
  } catch (error: any) {
    console.error(`\n❌ Error during swap: ${error.message}`);
    throw error;
  }
}

if (require.main === module) {
  main()
    .then(() => {
      console.log('\n✅ Script completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

export { main as swapForGas };
