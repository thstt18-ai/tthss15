import { ethers } from 'ethers';
import * as dotenv from 'dotenv';
import * as readline from 'readline';

dotenv.config();

const NETWORKS = {
  polygon: {
    rpc: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
    chainId: 137,
    nativeToken: 'MATIC',
    explorer: 'https://polygonscan.com',
  },
  amoy: {
    rpc: process.env.POLYGON_TESTNET_RPC_URL || 'https://rpc-amoy.polygon.technology',
    chainId: 80002,
    nativeToken: 'MATIC',
    explorer: 'https://amoy.polygonscan.com',
  },
  mainnet: {
    rpc: process.env.ETH_RPC_URL || 'https://eth-mainnet.g.alchemy.com/v2/your-api-key',
    chainId: 1,
    nativeToken: 'ETH',
    explorer: 'https://etherscan.io',
  },
};

type Network = keyof typeof NETWORKS;

interface FundingOptions {
  network: Network;
  contractAddress: string;
  amount: string;
  tokenAddress?: string;
}

function createInterface() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function question(rl: readline.Interface, query: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(query, resolve);
  });
}

async function fundContract(options: FundingOptions): Promise<string> {
  const { network, contractAddress, amount, tokenAddress } = options;
  const networkConfig = NETWORKS[network];

  console.log('\n💰 Пополнение баланса контракта...');
  console.log(`📡 Сеть: ${network}`);
  console.log(`📍 Адрес контракта: ${contractAddress}`);
  console.log(`💵 Сумма: ${amount} ${tokenAddress ? 'токенов' : networkConfig.nativeToken}\n`);

  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('PRIVATE_KEY не найден в переменных окружения');
  }

  const provider = new ethers.JsonRpcProvider(networkConfig.rpc);
  const wallet = new ethers.Wallet(privateKey, provider);

  console.log(`🔑 Отправитель: ${wallet.address}`);

  const balance = await provider.getBalance(wallet.address);
  console.log(`💼 Баланс отправителя: ${ethers.formatEther(balance)} ${networkConfig.nativeToken}\n`);

  try {
    if (tokenAddress) {
      console.log('🪙 Отправка ERC20 токенов...');

      const erc20Abi = [
        'function transfer(address to, uint256 amount) public returns (bool)',
        'function balanceOf(address account) public view returns (uint256)',
        'function decimals() public view returns (uint8)',
        'function symbol() public view returns (string)',
      ];

      const tokenContract = new ethers.Contract(tokenAddress, erc20Abi, wallet);

      const decimals = await tokenContract.decimals();
      const symbol = await tokenContract.symbol();
      const tokenBalance = await tokenContract.balanceOf(wallet.address);

      console.log(`🪙 Токен: ${symbol}`);
      console.log(`💼 Баланс токенов: ${ethers.formatUnits(tokenBalance, decimals)} ${symbol}\n`);

      const amountInWei = ethers.parseUnits(amount, decimals);

      if (tokenBalance < amountInWei) {
        throw new Error(`Недостаточно токенов. Доступно: ${ethers.formatUnits(tokenBalance, decimals)} ${symbol}`);
      }

      console.log('⏳ Отправка транзакции...');
      const tx = await tokenContract.transfer(contractAddress, amountInWei);
      console.log(`📝 TX Hash: ${tx.hash}`);

      console.log('⏳ Ожидание подтверждения...');
      const receipt = await tx.wait();

      console.log(`\n✅ Токены отправлены успешно!`);
      console.log(`🔗 Explorer: ${networkConfig.explorer}/tx/${receipt?.hash}\n`);

      return receipt?.hash || tx.hash;
    } else {
      console.log(`💸 Отправка нативных токенов (${networkConfig.nativeToken})...`);

      const amountInWei = ethers.parseEther(amount);

      if (balance < amountInWei) {
        throw new Error(
          `Недостаточно ${networkConfig.nativeToken}. Доступно: ${ethers.formatEther(balance)}`
        );
      }

      console.log('⏳ Отправка транзакции...');
      const tx = await wallet.sendTransaction({
        to: contractAddress,
        value: amountInWei,
      });

      console.log(`📝 TX Hash: ${tx.hash}`);

      console.log('⏳ Ожидание подтверждения...');
      const receipt = await tx.wait();

      console.log(`\n✅ Средства отправлены успешно!`);
      console.log(`🔗 Explorer: ${networkConfig.explorer}/tx/${receipt?.hash}\n`);

      return receipt?.hash || tx.hash;
    }
  } catch (error: any) {
    console.error('❌ Ошибка при отправке средств:', error.message);
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);

  console.log('═══════════════════════════════════════════════════');
  console.log('        ПОПОЛНЕНИЕ БАЛАНСА КОНТРАКТА');
  console.log('═══════════════════════════════════════════════════\n');

  const rl = createInterface();

  try {
    let network: Network;
    if (args[0] && ['polygon', 'amoy', 'mainnet'].includes(args[0])) {
      network = args[0] as Network;
    } else {
      const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
      network = (networkInput || 'amoy') as Network;
    }

    if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
      throw new Error('Неверная сеть. Используйте: polygon, amoy или mainnet');
    }

    const contractAddress =
      args[1] || (await question(rl, 'Введите адрес контракта: '));

    if (!ethers.isAddress(contractAddress)) {
      throw new Error('Неверный адрес контракта');
    }

    const amount = args[2] || (await question(rl, 'Введите сумму: '));

    if (isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      throw new Error('Неверная сумма');
    }

    const tokenInput = await question(
      rl,
      'Введите адрес ERC20 токена (Enter для нативного токена): '
    );
    const tokenAddress = tokenInput.trim() || undefined;

    if (tokenAddress && !ethers.isAddress(tokenAddress)) {
      throw new Error('Неверный адрес токена');
    }

    const confirm = await question(
      rl,
      `\nВы уверены, что хотите отправить ${amount} ${
        tokenAddress ? 'токенов' : NETWORKS[network].nativeToken
      } на ${contractAddress}? (yes/no): `
    );

    if (confirm.toLowerCase() !== 'yes') {
      console.log('❌ Операция отменена');
      rl.close();
      return;
    }

    rl.close();

    const txHash = await fundContract({
      network,
      contractAddress,
      amount,
      tokenAddress,
    });

    console.log('═══════════════════════════════════════════════════');
    console.log('✅ ПОПОЛНЕНИЕ ЗАВЕРШЕНО УСПЕШНО!');
    console.log('═══════════════════════════════════════════════════');
    console.log(`📝 TX Hash: ${txHash}`);
    console.log('═══════════════════════════════════════════════════\n');
  } catch (error: any) {
    rl.close();
    console.error('\n❌ ОШИБКА:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

export { fundContract };
