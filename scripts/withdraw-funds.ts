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

interface WithdrawOptions {
  network: Network;
  contractAddress: string;
  recipientAddress: string;
  amount?: string;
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

async function withdrawFunds(options: WithdrawOptions): Promise<string> {
  const { network, contractAddress, recipientAddress, amount, tokenAddress } = options;
  const networkConfig = NETWORKS[network];

  console.log('\n💸 Вывод средств с контракта...');
  console.log(`📡 Сеть: ${network}`);
  console.log(`📍 Адрес контракта: ${contractAddress}`);
  console.log(`📬 Получатель: ${recipientAddress}`);
  console.log(`💵 Сумма: ${amount || 'ВСЕ'} ${tokenAddress ? 'токенов' : networkConfig.nativeToken}\n`);

  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('PRIVATE_KEY не найден в переменных окружения');
  }

  const provider = new ethers.JsonRpcProvider(networkConfig.rpc);
  const wallet = new ethers.Wallet(privateKey, provider);

  console.log(`🔑 Отправитель (владелец контракта): ${wallet.address}\n`);

  const contractAbi = [
    'function withdraw(address token, address recipient, uint256 amount) public',
    'function withdrawAll(address recipient) public',
    'function owner() public view returns (address)',
  ];

  const contract = new ethers.Contract(contractAddress, contractAbi, wallet);

  try {
    const owner = await contract.owner();
    if (owner.toLowerCase() !== wallet.address.toLowerCase()) {
      throw new Error(
        `Вы не являетесь владельцем контракта. Владелец: ${owner}, Ваш адрес: ${wallet.address}`
      );
    }

    if (tokenAddress) {
      console.log('🪙 Вывод ERC20 токенов...');

      const erc20Abi = [
        'function balanceOf(address account) public view returns (uint256)',
        'function decimals() public view returns (uint8)',
        'function symbol() public view returns (string)',
      ];

      const tokenContract = new ethers.Contract(tokenAddress, erc20Abi, provider);

      const decimals = await tokenContract.decimals();
      const symbol = await tokenContract.symbol();
      const tokenBalance = await tokenContract.balanceOf(contractAddress);

      console.log(`🪙 Токен: ${symbol}`);
      console.log(`💼 Баланс контракта: ${ethers.formatUnits(tokenBalance, decimals)} ${symbol}\n`);

      if (tokenBalance === 0n) {
        throw new Error('На балансе контракта нет токенов для вывода');
      }

      const amountToWithdraw = amount
        ? ethers.parseUnits(amount, decimals)
        : tokenBalance;

      if (amountToWithdraw > tokenBalance) {
        throw new Error(
          `Недостаточно токенов на балансе. Доступно: ${ethers.formatUnits(tokenBalance, decimals)} ${symbol}`
        );
      }

      console.log('⏳ Отправка транзакции...');
      const tx = await contract.withdraw(tokenAddress, recipientAddress, amountToWithdraw);
      console.log(`📝 TX Hash: ${tx.hash}`);

      console.log('⏳ Ожидание подтверждения...');
      const receipt = await tx.wait();

      console.log(`\n✅ Токены выведены успешно!`);
      console.log(`🔗 Explorer: ${networkConfig.explorer}/tx/${receipt?.hash}\n`);

      return receipt?.hash || tx.hash;
    } else {
      console.log(`💸 Вывод нативных токенов (${networkConfig.nativeToken})...`);

      const contractBalance = await provider.getBalance(contractAddress);

      console.log(`💼 Баланс контракта: ${ethers.formatEther(contractBalance)} ${networkConfig.nativeToken}\n`);

      if (contractBalance === 0n) {
        throw new Error('На балансе контракта нет средств для вывода');
      }

      console.log('⏳ Отправка транзакции...');
      const tx = amount
        ? await contract.withdraw(ethers.ZeroAddress, recipientAddress, ethers.parseEther(amount))
        : await contract.withdrawAll(recipientAddress);

      console.log(`📝 TX Hash: ${tx.hash}`);

      console.log('⏳ Ожидание подтверждения...');
      const receipt = await tx.wait();

      console.log(`\n✅ Средства выведены успешно!`);
      console.log(`🔗 Explorer: ${networkConfig.explorer}/tx/${receipt?.hash}\n`);

      return receipt?.hash || tx.hash;
    }
  } catch (error: any) {
    console.error('❌ Ошибка при выводе средств:', error.message);
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);

  console.log('═══════════════════════════════════════════════════');
  console.log('        ВЫВОД СРЕДСТВ С КОНТРАКТА');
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

    const recipientAddress =
      args[2] || (await question(rl, 'Введите адрес получателя: '));

    if (!ethers.isAddress(recipientAddress)) {
      throw new Error('Неверный адрес получателя');
    }

    const amount =
      args[3] || (await question(rl, 'Введите сумму (Enter для вывода всех средств): '));

    if (amount && (isNaN(parseFloat(amount)) || parseFloat(amount) <= 0)) {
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
      `\nВы уверены, что хотите вывести ${amount || 'ВСЕ'} ${
        tokenAddress ? 'токенов' : NETWORKS[network].nativeToken
      } на ${recipientAddress}? (yes/no): `
    );

    if (confirm.toLowerCase() !== 'yes') {
      console.log('❌ Операция отменена');
      rl.close();
      return;
    }

    rl.close();

    const txHash = await withdrawFunds({
      network,
      contractAddress,
      recipientAddress,
      amount: amount || undefined,
      tokenAddress,
    });

    console.log('═══════════════════════════════════════════════════');
    console.log('✅ ВЫВОД ЗАВЕРШЕН УСПЕШНО!');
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

export { withdrawFunds };
