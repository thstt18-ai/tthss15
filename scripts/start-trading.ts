import { ethers } from 'ethers';
import * as dotenv from 'dotenv';
import * as readline from 'readline';

dotenv.config();

const NETWORKS = {
  polygon: {
    rpc: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
    chainId: 137,
    name: 'Polygon Mainnet',
    isMainnet: true,
  },
  amoy: {
    rpc: process.env.POLYGON_TESTNET_RPC_URL || 'https://rpc-amoy.polygon.technology',
    chainId: 80002,
    name: 'Polygon Amoy Testnet',
    isMainnet: false,
  },
  mainnet: {
    rpc: process.env.ETH_RPC_URL || 'https://eth-mainnet.g.alchemy.com/v2/your-api-key',
    chainId: 1,
    name: 'Ethereum Mainnet',
    isMainnet: true,
  },
};

type Network = keyof typeof NETWORKS;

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

async function performPreFlightChecks(network: Network): Promise<boolean> {
  console.log('\n🔍 Проверка готовности системы...\n');

  let allChecksPass = true;

  if (!process.env.PRIVATE_KEY) {
    console.log('❌ PRIVATE_KEY не настроен');
    allChecksPass = false;
  } else {
    console.log('✅ PRIVATE_KEY настроен');
  }

  if (!process.env.ONEINCH_API_KEY) {
    console.log('❌ ONEINCH_API_KEY не настроен');
    allChecksPass = false;
  } else {
    console.log('✅ ONEINCH_API_KEY настроен');
  }

  if (!process.env.ARBITRAGE_CONTRACT) {
    console.log('❌ ARBITRAGE_CONTRACT не настроен');
    allChecksPass = false;
  } else {
    console.log('✅ ARBITRAGE_CONTRACT настроен');
  }

  try {
    const provider = new ethers.JsonRpcProvider(NETWORKS[network].rpc);
    const blockNumber = await provider.getBlockNumber();
    console.log(`✅ RPC подключение: Блок ${blockNumber}`);
  } catch (error) {
    console.log('❌ Не удалось подключиться к RPC');
    allChecksPass = false;
  }

  if (NETWORKS[network].isMainnet && process.env.ENABLE_LIVE_TRADING !== 'true') {
    console.log('⚠️  ENABLE_LIVE_TRADING не включен для mainnet');
    console.log('💡 Установите ENABLE_LIVE_TRADING=true для реальной торговли');
    allChecksPass = false;
  }

  return allChecksPass;
}

async function startTradingSimulation(network: Network): Promise<void> {
  console.log('\n🎮 Запуск торговли в режиме СИМУЛЯЦИИ...\n');

  try {
    const axios = (await import('axios')).default;

    const response = await axios.post('http://localhost:5000/api/bot/start', {
      userId: 'demo-user-1',
    });

    if (response.data.success) {
      console.log('✅ Бот запущен в режиме симуляции');
      console.log('\n📊 Мониторинг:');
      console.log('- Dashboard: http://localhost:5000');
      console.log('- API Status: http://localhost:5000/api/bot/status');
      console.log('\n🛑 Остановка: POST http://localhost:5000/api/bot/stop');
    } else {
      throw new Error('Не удалось запустить бот');
    }
  } catch (error: any) {
    console.error('❌ Ошибка запуска:', error.message);
    console.log('\n💡 Убедитесь, что сервер запущен: npm run dev');
    throw error;
  }
}

async function startTradingLive(network: Network): Promise<void> {
  console.log('\n🔴 Запуск РЕАЛЬНОЙ торговли...\n');

  console.log('⚠️  ВНИМАНИЕ: Вы собираетесь запустить реальную торговлю!');
  console.log('⚠️  Это приведет к реальным транзакциям и расходам на gas');
  console.log('⚠️  Убедитесь, что все параметры проверены\n');

  const rl = createInterface();

  const confirm1 = await question(
    rl,
    'Вы проверили все параметры безопасности? (yes/no): '
  );

  if (confirm1.toLowerCase() !== 'yes') {
    console.log('❌ Запуск отменен. Проверьте параметры безопасности.');
    rl.close();
    process.exit(0);
  }

  const confirm2 = await question(
    rl,
    'Вы понимаете риски и готовы к реальной торговле? (yes/no): '
  );

  if (confirm2.toLowerCase() !== 'yes') {
    console.log('❌ Запуск отменен.');
    rl.close();
    process.exit(0);
  }

  const confirm3 = await question(
    rl,
    `Введите "START LIVE TRADING" для подтверждения: `
  );

  rl.close();

  if (confirm3 !== 'START LIVE TRADING') {
    console.log('❌ Неверное подтверждение. Запуск отменен.');
    process.exit(0);
  }

  try {
    const axios = (await import('axios')).default;

    const enableResponse = await axios.post('http://localhost:5000/api/bot/config', {
      userId: 'demo-user-1',
      enableRealTrading: true,
    });

    if (enableResponse.data.success) {
      console.log('✅ Реальная торговля включена в конфигурации');
    }

    const response = await axios.post('http://localhost:5000/api/bot/start', {
      userId: 'demo-user-1',
    });

    if (response.data.success) {
      console.log('\n✅ Бот запущен в режиме РЕАЛЬНОЙ торговли');
      console.log('\n⚠️  КРИТИЧЕСКИ ВАЖНО:');
      console.log('- Постоянно мониторьте Dashboard');
      console.log('- Следите за лимитами убытков');
      console.log('- Будьте готовы остановить бот в любой момент');
      console.log('\n📊 Мониторинг:');
      console.log('- Dashboard: http://localhost:5000');
      console.log('- API Status: http://localhost:5000/api/bot/status');
      console.log('\n🛑 АВАРИЙНАЯ ОСТАНОВКА: POST http://localhost:5000/api/bot/stop');
    } else {
      throw new Error('Не удалось запустить бот');
    }
  } catch (error: any) {
    console.error('❌ Ошибка запуска:', error.message);
    throw error;
  }
}

async function startTrading(network: Network, mode: 'simulation' | 'live'): Promise<void> {
  console.log('═══════════════════════════════════════════════════');
  console.log('        ЗАПУСК ТОРГОВЛИ');
  console.log('═══════════════════════════════════════════════════');
  console.log(`🌐 Сеть: ${NETWORKS[network].name}`);
  console.log(`🎯 Режим: ${mode === 'live' ? '🔴 РЕАЛЬНАЯ ТОРГОВЛЯ' : '🎮 СИМУЛЯЦИЯ'}\n`);

  try {
    const checksPass = await performPreFlightChecks(network);

    if (!checksPass) {
      console.log('\n❌ Проверки безопасности не пройдены');
      console.log('💡 Запустите: tsx scripts/prepare-trading.ts');
      process.exit(1);
    }

    console.log('\n✅ Все проверки пройдены\n');

    if (mode === 'live') {
      if (!NETWORKS[network].isMainnet) {
        console.log('⚠️  Вы выбрали testnet, но режим "live"');
        console.log('💡 Реальная торговля работает только на mainnet');
        console.log('🎮 Запуск в режиме симуляции...');
        await startTradingSimulation(network);
      } else {
        await startTradingLive(network);
      }
    } else {
      await startTradingSimulation(network);
    }

    console.log('\n═══════════════════════════════════════════════════');
    console.log('✅ ТОРГОВЛЯ ЗАПУЩЕНА!');
    console.log('═══════════════════════════════════════════════════\n');
  } catch (error: any) {
    console.error('\n❌ ЗАПУСК НЕУДАЧЕН:', error.message);
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const network = (args[0] || 'amoy') as Network;
  const mode = args.includes('--live') ? 'live' : 'simulation';

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.error('❌ Неверная сеть. Используйте: polygon, amoy или mainnet');
    process.exit(1);
  }

  await startTrading(network, mode);
}

if (require.main === module) {
  main();
}

export { startTrading };
