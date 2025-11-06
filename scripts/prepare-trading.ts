import { ethers } from 'ethers';
import * as dotenv from 'dotenv';

dotenv.config();

const AAVE_V3_POOLS = {
  polygon: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
  amoy: '0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951',
  mainnet: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
};

const NETWORKS = {
  polygon: {
    rpc: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
    chainId: 137,
    name: 'Polygon Mainnet',
  },
  amoy: {
    rpc: process.env.POLYGON_TESTNET_RPC_URL || 'https://rpc-amoy.polygon.technology',
    chainId: 80002,
    name: 'Polygon Amoy Testnet',
  },
  mainnet: {
    rpc: process.env.ETH_RPC_URL || 'https://eth-mainnet.g.alchemy.com/v2/your-api-key',
    chainId: 1,
    name: 'Ethereum Mainnet',
  },
};

type Network = keyof typeof NETWORKS;

interface RiskLimits {
  maxDailyLoss: number;
  maxSlippage: number;
  maxGasPrice: number;
  minProfitAfterGas: number;
  maxPositionSize: number;
  equityDrawdownStop: number;
}

const DEFAULT_RISK_LIMITS: RiskLimits = {
  maxDailyLoss: 50,
  maxSlippage: 0.5,
  maxGasPrice: 60,
  minProfitAfterGas: 1,
  maxPositionSize: 100,
  equityDrawdownStop: 10,
};

async function checkEnvironment(): Promise<void> {
  console.log('\n🔍 Проверка переменных окружения...\n');

  const required = [
    'PRIVATE_KEY',
    'POLYGON_RPC_URL',
    'ONEINCH_API_KEY',
  ];

  const missing: string[] = [];

  for (const key of required) {
    const value = process.env[key];
    if (!value || value.trim() === '') {
      missing.push(key);
      console.log(`❌ ${key}: Не настроен`);
    } else {
      console.log(`✅ ${key}: Настроен`);
    }
  }

  const optional = [
    'ETHERSCAN_API_KEY',
    'POLYGONSCAN_API_KEY',
    'REDIS_URL',
    'ENABLE_LIVE_TRADING',
  ];

  for (const key of optional) {
    const value = process.env[key];
    if (!value || value.trim() === '') {
      console.log(`⚠️  ${key}: Не настроен (опционально)`);
    } else {
      console.log(`✅ ${key}: Настроен`);
    }
  }

  if (missing.length > 0) {
    throw new Error(`Отсутствуют обязательные переменные окружения: ${missing.join(', ')}`);
  }

  console.log('\n✅ Все обязательные переменные окружения настроены\n');
}

async function checkContractDeployment(network: Network): Promise<string> {
  console.log('\n🔍 Проверка развертывания контракта...\n');

  const contractAddress = process.env.ARBITRAGE_CONTRACT;

  if (!contractAddress || !ethers.isAddress(contractAddress)) {
    console.log('❌ Контракт не развернут или адрес неверен');
    console.log('💡 Запустите: npm run auto-deploy или tsx scripts/deploy-contract.ts');
    throw new Error('Контракт арбитража не развернут');
  }

  const provider = new ethers.JsonRpcProvider(NETWORKS[network].rpc);

  const code = await provider.getCode(contractAddress);
  if (code === '0x') {
    throw new Error(`По адресу ${contractAddress} нет контракта`);
  }

  console.log(`✅ Контракт развернут: ${contractAddress}\n`);
  return contractAddress;
}

async function checkWalletBalance(network: Network): Promise<void> {
  console.log('\n💰 Проверка баланса кошелька...\n');

  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('PRIVATE_KEY не найден');
  }

  const provider = new ethers.JsonRpcProvider(NETWORKS[network].rpc);
  const wallet = new ethers.Wallet(privateKey, provider);

  const balance = await provider.getBalance(wallet.address);
  const balanceInEther = ethers.formatEther(balance);

  console.log(`🔑 Адрес кошелька: ${wallet.address}`);
  console.log(`💵 Баланс: ${balanceInEther} ${network === 'mainnet' ? 'ETH' : 'MATIC'}\n`);

  const minBalance = network === 'mainnet' ? 0.1 : 1.0;
  if (parseFloat(balanceInEther) < minBalance) {
    console.log(`⚠️  Низкий баланс! Рекомендуется минимум ${minBalance} ${network === 'mainnet' ? 'ETH' : 'MATIC'}`);
  } else {
    console.log('✅ Баланс достаточен для торговли\n');
  }
}

async function checkAavePool(network: Network): Promise<void> {
  console.log('\n🏦 Проверка Aave V3 Pool...\n');

  const poolAddress = AAVE_V3_POOLS[network];
  console.log(`📍 Aave V3 Pool: ${poolAddress}`);

  const provider = new ethers.JsonRpcProvider(NETWORKS[network].rpc);
  const code = await provider.getCode(poolAddress);

  if (code === '0x') {
    throw new Error('Aave V3 Pool не найден на этой сети');
  }

  console.log('✅ Aave V3 Pool доступен\n');
}

async function displayRiskLimits(): Promise<void> {
  console.log('\n🛡️  КОНФИГУРАЦИЯ БЕЗОПАСНОСТИ:\n');
  console.log('═══════════════════════════════════════════════════');

  const enableLiveTrading = process.env.ENABLE_LIVE_TRADING === 'true';
  console.log(`LIVE Trading: ${enableLiveTrading ? '🔴 ВКЛЮЧЕНО' : '🟢 ВЫКЛЮЧЕНО'}`);

  const limits = DEFAULT_RISK_LIMITS;
  console.log(`Max Daily Loss: $${limits.maxDailyLoss}`);
  console.log(`Max Slippage: ${limits.maxSlippage}%`);
  console.log(`Max Gas Price: ${limits.maxGasPrice} Gwei`);
  console.log(`Min Profit After Gas: $${limits.minProfitAfterGas}`);
  console.log(`Max Position Size: $${limits.maxPositionSize}`);
  console.log(`Equity Drawdown Stop: ${limits.equityDrawdownStop}%`);

  console.log('═══════════════════════════════════════════════════\n');

  if (!enableLiveTrading) {
    console.log('ℹ️  Система работает в режиме СИМУЛЯЦИИ');
    console.log('💡 Для включения реальной торговли установите ENABLE_LIVE_TRADING=true\n');
  } else {
    console.log('⚠️  ВНИМАНИЕ: Реальная торговля ВКЛЮЧЕНА!');
    console.log('💡 Убедитесь, что все параметры настроены правильно\n');
  }
}

async function prepareTrading(network: Network): Promise<void> {
  console.log('═══════════════════════════════════════════════════');
  console.log('        ПОДГОТОВКА К ТОРГОВЛЕ');
  console.log('═══════════════════════════════════════════════════');
  console.log(`🌐 Сеть: ${NETWORKS[network].name}\n`);

  try {
    await checkEnvironment();

    await checkWalletBalance(network);

    await checkContractDeployment(network);

    await checkAavePool(network);

    await displayRiskLimits();

    console.log('═══════════════════════════════════════════════════');
    console.log('✅ ПОДГОТОВКА ЗАВЕРШЕНА УСПЕШНО!');
    console.log('═══════════════════════════════════════════════════');
    console.log('\n📋 СЛЕДУЮЩИЕ ШАГИ:');
    console.log('1. Проверьте конфигурацию в Settings → Trading Parameters');
    console.log('2. Убедитесь, что контракт авторизован для торговли');
    console.log('3. Проверьте баланс контракта для flash loans');
    console.log('4. Запустите: tsx scripts/start-trading.ts\n');
  } catch (error: any) {
    console.error('\n❌ ПОДГОТОВКА НЕУДАЧНА:', error.message);
    console.log('\n💡 Рекомендации:');
    console.log('- Проверьте переменные окружения в .env');
    console.log('- Разверните контракт: npm run auto-deploy');
    console.log('- Пополните баланс кошелька');
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const network = (args[0] || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.error('❌ Неверная сеть. Используйте: polygon, amoy или mainnet');
    process.exit(1);
  }

  await prepareTrading(network);
}

if (require.main === module) {
  main();
}

export { prepareTrading };
