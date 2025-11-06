
import { ethers } from 'ethers';
import { promises as fs } from 'fs';

interface TxInput {
  chainId: number;
  from: string;
  to: string;
  data: string;
  value: string;
  keystorePath?: string;
  keystorePassword?: string;
  rpcList: string[];
  preferFlashbots?: boolean;
  isTestnet?: boolean;
}

interface TxSuccess {
  success: true;
  txHash: string;
  chainId: number;
  gasUsed: number;
  effectiveGasPrice: string;
}

interface TxError {
  success: false;
  error: string;
  description: string;
  recommendedAction?: string;
  needed?: string;
  current?: string;
  faucet?: string;
}

type TxResult = TxSuccess | TxError;

export class AutoSignService {
  private maxRetries = 6;
  private maxRetriesPerRpc = 3;
  private rpcTimeout = 8000;
  private totalTimeout = 30000;

  async broadcast(input: TxInput): Promise<TxResult> {
    const startTime = Date.now();

    try {
      // Step 1: Check balance and gas
      const provider = new ethers.JsonRpcProvider(input.rpcList[0]);
      const balance = await provider.getBalance(input.from);
      
      // Get gas price
      const feeData = await provider.getFeeData();
      const isEIP1559 = feeData.maxFeePerGas !== null;

      // Step 2: Prepare tx object
      let gasLimit = 21000;
      try {
        const estimated = await provider.estimateGas({
          from: input.from,
          to: input.to,
          data: input.data,
          value: input.value
        });
        gasLimit = Math.floor(Number(estimated) * 1.15);
      } catch (e) {
        console.log('Gas estimation failed, using 200k');
        gasLimit = 200000;
      }

      let maxFeePerGas: bigint;
      let maxPriorityFeePerGas: bigint;

      if (isEIP1559 && feeData.maxFeePerGas) {
        maxPriorityFeePerGas = input.chainId === 137 
          ? ethers.parseUnits('0.1', 'gwei') 
          : ethers.parseUnits('1.5', 'gwei');
        
        maxFeePerGas = (feeData.maxFeePerGas * 2n) + maxPriorityFeePerGas;
      } else {
        // Legacy
        maxFeePerGas = input.isTestnet 
          ? ethers.parseUnits('1', 'gwei')
          : (feeData.gasPrice || ethers.parseUnits('30', 'gwei'));
        maxPriorityFeePerGas = 0n;
      }

      // Check balance
      const requiredBalance = BigInt(gasLimit) * maxFeePerGas;
      if (balance < requiredBalance) {
        if (input.isTestnet) {
          const faucets: Record<number, string> = {
            80002: 'https://faucet.polygon.technology/',
            11155111: 'https://sepoliafaucet.com'
          };

          return {
            success: false,
            error: 'TOP_UP_TESTNET_FAUCET',
            description: 'Insufficient testnet balance for gas',
            faucet: faucets[input.chainId] || 'https://faucet.polygon.technology/',
            needed: requiredBalance.toString(),
            current: balance.toString()
          };
        }

        return {
          success: false,
          error: 'INSUFFICIENT_BALANCE_FOR_GAS',
          description: 'Wallet balance too low for gas fees',
          needed: requiredBalance.toString(),
          current: balance.toString()
        };
      }

      const nonce = await provider.getTransactionCount(input.from, 'pending');

      const txRequest: any = {
        to: input.to,
        data: input.data,
        value: input.value,
        chainId: input.chainId,
        nonce: nonce,
        gasLimit: gasLimit
      };

      if (isEIP1559) {
        txRequest.maxFeePerGas = maxFeePerGas;
        txRequest.maxPriorityFeePerGas = maxPriorityFeePerGas;
        txRequest.type = 2;
      } else {
        txRequest.gasPrice = maxFeePerGas;
      }

      // Step 3: Sign transaction
      let signedTx: string;
      
      if (input.keystorePath && input.keystorePassword) {
        // Use encrypted keystore
        const keystoreJson = await fs.readFile(input.keystorePath, 'utf-8');
        const password = input.keystorePassword.startsWith('Env:')
          ? process.env[input.keystorePassword.slice(4)] || ''
          : input.keystorePassword;
        
        const wallet = await ethers.Wallet.fromEncryptedJson(keystoreJson, password);
        signedTx = await wallet.signTransaction(txRequest);
      } else if (process.env.PRIVATE_KEY) {
        // Use plain private key
        const wallet = new ethers.Wallet(process.env.PRIVATE_KEY);
        signedTx = await wallet.signTransaction(txRequest);
      } else {
        return {
          success: false,
          error: 'NO_SIGNING_METHOD',
          description: 'No keystore or private key available for signing'
        };
      }

      // Step 4: Flashbots (if requested)
      let rpcUrls = [...input.rpcList];
      if (input.preferFlashbots && (input.chainId === 1 || input.chainId === 137)) {
        const flashbotsRpc = input.chainId === 1 
          ? 'https://rpc.flashbots.net'
          : 'https://polygon-bor.flashbots.net';
        rpcUrls.unshift(flashbotsRpc);
      }

      // Step 5: Send with retries
      let lastError: any;
      let currentNonce = nonce;
      let currentMaxPriorityFee = maxPriorityFeePerGas;
      let currentGasLimit = gasLimit;

      for (let rpcIndex = 0; rpcIndex < rpcUrls.length && rpcIndex < 2; rpcIndex++) {
        const rpcUrl = rpcUrls[rpcIndex];
        const rpcProvider = new ethers.JsonRpcProvider(rpcUrl);

        for (let attempt = 0; attempt < this.maxRetriesPerRpc; attempt++) {
          if (Date.now() - startTime > this.totalTimeout) {
            return {
              success: false,
              error: 'TIMEOUT',
              description: 'Transaction broadcast exceeded 30s timeout'
            };
          }

          try {
            // Re-sign if parameters changed
            if (attempt > 0) {
              txRequest.nonce = currentNonce;
              txRequest.gasLimit = currentGasLimit;
              if (isEIP1559) {
                txRequest.maxPriorityFeePerGas = currentMaxPriorityFee;
                txRequest.maxFeePerGas = (feeData.maxFeePerGas || 0n) * 2n + currentMaxPriorityFee;
              }

              if (process.env.PRIVATE_KEY) {
                const wallet = new ethers.Wallet(process.env.PRIVATE_KEY);
                signedTx = await wallet.signTransaction(txRequest);
              } else if (input.keystorePath && input.keystorePassword) {
                const keystoreJson = await fs.readFile(input.keystorePath, 'utf-8');
                const password = input.keystorePassword.startsWith('Env:')
                  ? process.env[input.keystorePassword.slice(4)] || ''
                  : input.keystorePassword;
                const wallet = await ethers.Wallet.fromEncryptedJson(keystoreJson, password);
                signedTx = await wallet.signTransaction(txRequest);
              }
            }

            const tx = await rpcProvider.broadcastTransaction(signedTx);
            const receipt = await tx.wait(1);

            return {
              success: true,
              txHash: receipt!.hash,
              chainId: input.chainId,
              gasUsed: Number(receipt!.gasUsed),
              effectiveGasPrice: receipt!.gasPrice.toString()
            };

          } catch (error: any) {
            lastError = error;
            const errorMessage = error.message || error.toString();

            if (errorMessage.includes('nonce too low')) {
              currentNonce++;
              console.log(`Nonce too low, incrementing to ${currentNonce}`);
              continue;
            }

            if (errorMessage.includes('replacement transaction underpriced')) {
              currentMaxPriorityFee = (currentMaxPriorityFee * 115n) / 100n;
              console.log(`Increasing priority fee to ${currentMaxPriorityFee}`);
              continue;
            }

            if (errorMessage.includes('intrinsic gas too low')) {
              currentGasLimit = Math.floor(currentGasLimit * 1.2);
              console.log(`Increasing gas limit to ${currentGasLimit}`);
              continue;
            }

            if (errorMessage.includes('insufficient funds')) {
              return {
                success: false,
                error: 'INSUFFICIENT_BALANCE',
                description: 'Wallet has insufficient funds for transaction + gas'
              };
            }
          }
        }
      }

      return {
        success: false,
        error: 'BROADCAST_FAILED',
        description: lastError?.message || 'All broadcast attempts failed',
        recommendedAction: 'INCREASE_GAS_PRICE'
      };

    } catch (error: any) {
      return {
        success: false,
        error: 'UNKNOWN_ERR',
        description: error.message || 'Unknown error during broadcast'
      };
    }
  }
}

export const autoSignService = new AutoSignService();
