import * as readline from 'readline';
import { deployWithCREATE2 } from './deploy-contract';
import { fundContract } from './fund-contract';
import { withdrawFunds } from './withdraw-funds';
import { prepareTrading } from './prepare-trading';
import { startTrading } from './start-trading';

type Network = 'polygon' | 'amoy' | 'mainnet';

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

async function displayMenu(): Promise<void> {
  console.log('\n╔═══════════════════════════════════════════════════╗');
  console.log('║          УПРАВЛЕНИЕ ТОРГОВЫМ БОТОМ                ║');
  console.log('╚═══════════════════════════════════════════════════╝\n');
  console.log('Выберите действие:\n');
  console.log('1. 🚀 Развернуть контракт (CREATE2 + верификация)');
  console.log('2. 💰 Пополнить баланс контракта');
  console.log('3. 💸 Вывести средства с контракта');
  console.log('4. 🔍 Подготовить систему к торговле');
  console.log('5. 🎮 Запустить торговлю (симуляция)');
  console.log('6. 🔴 Запустить реальную торговлю');
  console.log('7. 📊 Проверить статус системы');
  console.log('8. ❌ Выход\n');
}

async function handleDeployContract(rl: readline.Interface): Promise<void> {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('        РАЗВЕРТЫВАНИЕ КОНТРАКТА');
  console.log('═══════════════════════════════════════════════════\n');

  const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
  const network = (networkInput || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  const verifyInput = await question(rl, 'Верифицировать контракт на Etherscan? (yes/no) [yes]: ');
  const verify = verifyInput.toLowerCase() !== 'no';

  const useLedgerInput = await question(rl, 'Использовать Ledger для подписи? (yes/no) [no]: ');
  const useLedger = useLedgerInput.toLowerCase() === 'yes';

  try {
    await deployWithCREATE2({ network, verify, useLedger });
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handleFundContract(rl: readline.Interface): Promise<void> {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('        ПОПОЛНЕНИЕ БАЛАНСА КОНТРАКТА');
  console.log('═══════════════════════════════════════════════════\n');

  const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
  const network = (networkInput || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  const contractAddress = await question(rl, 'Введите адрес контракта: ');
  const amount = await question(rl, 'Введите сумму: ');
  const tokenAddress = await question(rl, 'Введите адрес токена (Enter для нативного): ');

  try {
    await fundContract({
      network,
      contractAddress,
      amount,
      tokenAddress: tokenAddress || undefined,
    });
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handleWithdrawFunds(rl: readline.Interface): Promise<void> {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('        ВЫВОД СРЕДСТВ С КОНТРАКТА');
  console.log('═══════════════════════════════════════════════════\n');

  const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
  const network = (networkInput || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  const contractAddress = await question(rl, 'Введите адрес контракта: ');
  const recipientAddress = await question(rl, 'Введите адрес получателя: ');
  const amount = await question(rl, 'Введите сумму (Enter для всех): ');
  const tokenAddress = await question(rl, 'Введите адрес токена (Enter для нативного): ');

  try {
    await withdrawFunds({
      network,
      contractAddress,
      recipientAddress,
      amount: amount || undefined,
      tokenAddress: tokenAddress || undefined,
    });
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handlePrepareTrading(rl: readline.Interface): Promise<void> {
  const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
  const network = (networkInput || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  try {
    await prepareTrading(network);
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handleStartTradingSimulation(rl: readline.Interface): Promise<void> {
  const networkInput = await question(rl, 'Выберите сеть (polygon/amoy/mainnet) [amoy]: ');
  const network = (networkInput || 'amoy') as Network;

  if (!['polygon', 'amoy', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  try {
    await startTrading(network, 'simulation');
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handleStartTradingLive(rl: readline.Interface): Promise<void> {
  console.log('\n⚠️  ВНИМАНИЕ: Вы собираетесь запустить РЕАЛЬНУЮ торговлю!');

  const confirm = await question(rl, 'Вы уверены? Введите "yes" для подтверждения: ');

  if (confirm.toLowerCase() !== 'yes') {
    console.log('❌ Операция отменена');
    return;
  }

  const networkInput = await question(rl, 'Выберите сеть (polygon/mainnet) [polygon]: ');
  const network = (networkInput || 'polygon') as Network;

  if (network === 'amoy') {
    console.log('❌ Реальная торговля доступна только на mainnet (polygon/mainnet)');
    return;
  }

  if (!['polygon', 'mainnet'].includes(network)) {
    console.log('❌ Неверная сеть');
    return;
  }

  try {
    await startTrading(network, 'live');
  } catch (error: any) {
    console.error('❌ Ошибка:', error.message);
  }
}

async function handleCheckStatus(): Promise<void> {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('        СТАТУС СИСТЕМЫ');
  console.log('═══════════════════════════════════════════════════\n');

  try {
    const axios = (await import('axios')).default;
    const response = await axios.get('http://localhost:5000/api/bot/status');

    if (response.data) {
      console.log('✅ Сервер работает');
      console.log(`📊 Статус бота: ${response.data.isRunning ? '🟢 Запущен' : '🔴 Остановлен'}`);
      console.log(`🌐 Сеть: ${response.data.networkMode || 'Unknown'}`);
      console.log(`💰 Режим: ${response.data.enableRealTrading ? '🔴 Реальная торговля' : '🎮 Симуляция'}`);
    }
  } catch (error) {
    console.log('❌ Сервер не запущен или недоступен');
    console.log('💡 Запустите: npm run dev');
  }

  console.log('\n═══════════════════════════════════════════════════\n');
}

async function main() {
  const rl = createInterface();

  let running = true;

  while (running) {
    await displayMenu();

    const choice = await question(rl, 'Ваш выбор (1-8): ');

    switch (choice) {
      case '1':
        await handleDeployContract(rl);
        break;
      case '2':
        await handleFundContract(rl);
        break;
      case '3':
        await handleWithdrawFunds(rl);
        break;
      case '4':
        await handlePrepareTrading(rl);
        break;
      case '5':
        await handleStartTradingSimulation(rl);
        break;
      case '6':
        await handleStartTradingLive(rl);
        break;
      case '7':
        await handleCheckStatus();
        break;
      case '8':
        console.log('\n👋 До свидания!\n');
        running = false;
        break;
      default:
        console.log('\n❌ Неверный выбор. Попробуйте снова.\n');
    }

    if (running && choice !== '7') {
      await question(rl, '\nНажмите Enter для продолжения...');
    }
  }

  rl.close();
}

if (require.main === module) {
  main();
}
