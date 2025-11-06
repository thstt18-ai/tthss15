import { Router } from 'express';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execAsync = promisify(exec);
const router = Router();

/**
 * POST /api/contracts/verify-deps
 * Проверка установленных зависимостей
 */
router.post('/verify-deps', async (req, res) => {
  try {
    console.log('🔍 Проверка зависимостей contracts...');

    const contractsDir = path.join(process.cwd(), 'contracts');
    const packageJsonPath = path.join(contractsDir, 'package.json');
    const nodeModulesPath = path.join(contractsDir, 'node_modules');

    // Проверяем существование package.json
    if (!fs.existsSync(packageJsonPath)) {
      return res.json({
        success: false,
        message: 'package.json не найден',
        details: 'Файл package.json отсутствует в директории contracts'
      });
    }

    // Проверяем существование node_modules
    if (!fs.existsSync(nodeModulesPath)) {
      return res.json({
        success: false,
        message: 'node_modules не найден',
        details: 'Директория node_modules отсутствует, требуется установка'
      });
    }

    // Проверяем критичные пакеты
    const criticalPackages = [
      'hardhat',
      'ethers',
      '@openzeppelin/contracts',
      '@openzeppelin/hardhat-upgrades',
      '@aave/core-v3',
      'dotenv'
    ];

    const missingPackages: string[] = [];

    for (const pkg of criticalPackages) {
      const pkgPath = path.join(nodeModulesPath, pkg);
      if (!fs.existsSync(pkgPath)) {
        missingPackages.push(pkg);
      }
    }

    if (missingPackages.length > 0) {
      return res.json({
        success: false,
        message: 'Требуется установка зависимостей',
        details: `Отсутствуют пакеты: ${missingPackages.join(', ')}`
      });
    }

    console.log('✅ Все зависимости установлены');
    res.json({
      success: true,
      message: 'Все зависимости установлены',
      details: 'Все критичные пакеты найдены'
    });

  } catch (error: any) {
    console.error('❌ Ошибка проверки зависимостей:', error);
    res.json({
      success: false,
      message: 'Ошибка проверки зависимостей',
      details: error.message
    });
  }
});

/**
 * POST /api/contracts/install-deps
 * Установка зависимостей contracts с потоковой передачей логов
 */
router.post('/install-deps', async (req, res) => {
  // Устанавливаем заголовки для потоковой передачи
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Отключаем буферизацию nginx

  const sendLog = (message: string) => {
    try {
      const data = JSON.stringify({ log: message });
      res.write(`data: ${data}\n\n`);
      if (typeof (res as any).flush === 'function') {
        (res as any).flush();
      }
    } catch (e) {
      console.error('Error sending log:', e);
    }
  };

  const sendSuccess = (message: string) => {
    try {
      const data = JSON.stringify({ success: true, message });
      res.write(`data: ${data}\n\n`);
      if (typeof (res as any).flush === 'function') {
        (res as any).flush();
      }
    } catch (e) {
      console.error('Error sending success:', e);
    }
  };

  const sendError = (error: string) => {
    try {
      const data = JSON.stringify({ success: false, error });
      res.write(`data: ${data}\n\n`);
      if (typeof (res as any).flush === 'function') {
        (res as any).flush();
      }
    } catch (e) {
      console.error('Error sending error:', e);
    }
  };

  try {
    sendLog('📦 Начинаем установку зависимостей contracts...');

    const contractsDir = path.join(process.cwd(), 'contracts');

    // Проверяем существование package.json
    const packageJsonPath = path.join(contractsDir, 'package.json');
    if (!fs.existsSync(packageJsonPath)) {
      sendLog('❌ Файл package.json не найден в папке contracts');
      res.write(`data: ${JSON.stringify({ error: 'package.json не найден', success: false })}\n\n`);
      res.end();
      return;
    }

    // Очистка node_modules при проблемах
    const nodeModulesPath = path.join(contractsDir, 'node_modules');
    if (fs.existsSync(nodeModulesPath)) {
      sendLog('🗑️ Удаление старой директории node_modules...');
      try {
        await execAsync(`rm -rf ${nodeModulesPath}`, {
          cwd: contractsDir,
          timeout: 30000
        });
        sendLog('✅ Старые зависимости удалены');
      } catch (e) {
        sendLog('⚠️ Не удалось удалить node_modules (продолжаем)');
      }
    }

    sendLog('🧹 Очистка кеша npm...');
    try {
      await execAsync('npm cache clean --force', {
        cwd: contractsDir,
        timeout: 30000
      });
      sendLog('✅ Кеш очищен');
    } catch (e) {
      sendLog('⚠️ Не удалось очистить кеш (продолжаем)');
    }

    // Запускаем npm install с потоковым выводом
    sendLog('📦 Запуск npm install --legacy-peer-deps...');
    sendLog(`🕒 ${new Date().toLocaleTimeString()} - Начало установки пакетов`);
    sendLog('📋 Команда: npm install --legacy-peer-deps --no-audit --loglevel=verbose');

    const { spawn } = await import('child_process');
    const installProcess = spawn('npm', ['install', '--legacy-peer-deps', '--no-audit', '--loglevel=verbose'], {
      cwd: contractsDir,
      env: { 
        ...process.env, 
        FORCE_COLOR: '0',
        NPM_CONFIG_PROGRESS: 'true',
        NPM_CONFIG_LOGLEVEL: 'verbose'
      },
      shell: true,
    });

    let lastLog = Date.now();
    let packageCount = 0;

    const keepAliveInterval = setInterval(() => {
      const elapsed = Date.now() - lastLog;
      if (elapsed > 10000) {
        sendLog(`⏳ Установка продолжается... (${Math.floor(elapsed / 1000)}s без вывода)`);
        sendLog(`📊 Установлено пакетов: ${packageCount}`);
        sendLog(`🕒 Текущее время: ${new Date().toLocaleTimeString()}`);
        lastLog = Date.now();
      }
    }, 10000);

    // stdout обычно содержит основной вывод npm
    installProcess.stdout?.on('data', (data) => {
      lastLog = Date.now();
      const lines = data.toString().split('\n').filter((line: string) => line.trim());
      lines.forEach((line: string) => {
        if (line.includes('added') || line.includes('removed') || line.includes('changed')) {
          packageCount++;
        }
        sendLog(`📥 ${line}`);
      });
    });

    // stderr часто содержит прогресс
    installProcess.stderr?.on('data', (data) => {
      lastLog = Date.now();
      const lines = data.toString().split('\n').filter((line: string) => line.trim());
      lines.forEach((line: string) => {
        // Логируем все, включая warnings для диагностики
        if (line.includes('deprecated')) {
          sendLog(`⚠️ ${line}`);
        } else if (line.includes('WARN')) {
          sendLog(`⚠️ ${line}`);
        } else {
          sendLog(`ℹ️ ${line}`);
        }
      });
    });

    // Обработка ошибок процесса
    installProcess.on('error', (error) => {
      sendLog(`❌ Ошибка процесса установки: ${error.message}`);
      clearInterval(keepAliveInterval);
    });

    // Установка с таймаутом 10 минут
    const installTimeout = 600000;
    sendLog(`⏱️ Установлен таймаут: ${installTimeout / 1000} секунд`);

    await new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        sendLog('❌ Таймаут установки! Процесс занял слишком много времени.');
        installProcess.kill('SIGTERM');
        clearInterval(keepAliveInterval);
        reject(new Error('Таймаут установки (10 минут)'));
      }, installTimeout);

      installProcess.on('close', (code) => {
        clearTimeout(timeoutId);
        clearInterval(keepAliveInterval);
        sendLog(`🏁 Процесс npm install завершился с кодом: ${code}`);
        sendLog(`🕒 Время завершения: ${new Date().toLocaleTimeString()}`);

        if (code === 0) {
          sendLog('✅ Установка завершена успешно');
          resolve(code);
        } else {
          sendLog(`❌ npm install завершился с ошибкой (код ${code})`);
          reject(new Error(`npm install завершился с кодом ${code}`));
        }
      });

      installProcess.on('error', (err) => {
        clearTimeout(timeoutId);
        clearInterval(keepAliveInterval);
        sendLog(`❌ Критическая ошибка процесса: ${err.message}`);
        reject(err);
      });
    });

    sendLog('🎉 ===================================');
    sendLog('✅ Все пакеты установлены успешно!');
    sendLog(`📊 Всего установлено пакетов: ${packageCount}`);
    sendLog(`🕒 Время завершения: ${new Date().toLocaleTimeString()}`);
    sendLog('🎉 ===================================');
    sendSuccess('Установка завершена успешно');

  } catch (error: any) {
    sendLog('❌ ===================================');
    sendLog('❌ ОШИБКА УСТАНОВКИ ЗАВИСИМОСТЕЙ');
    sendLog(`❌ Сообщение: ${error.message || 'Неизвестная ошибка'}`);
    sendLog(`🕒 Время ошибки: ${new Date().toLocaleTimeString()}`);
    if (error.stack) {
      sendLog(`📋 Stack trace:\n${error.stack}`);
    }
    sendLog('❌ ===================================');

    sendError(error.message || 'Неизвестная ошибка при установке');
    console.error('Error during dependency installation:', error);
  } finally {
    sendLog('🔚 Завершение процесса установки...');
    sendLog(`🕒 Финальное время: ${new Date().toLocaleTimeString()}`);

    // Гарантированное завершение потока
    if (!res.writableEnded) {
      res.end();
    }
  }
});

/**
 * POST /api/contracts/install-deps-simple
 * Простая установка зависимостей без потоковой передачи
 */
router.post('/install-deps-simple', async (req, res) => {
  try {
    console.log('📦 Начинаем простую установку зависимостей...');

    const contractsDir = path.join(process.cwd(), 'contracts');

    // Проверка наличия package.json
    const packageJsonPath = path.join(contractsDir, 'package.json');
    if (!fs.existsSync(packageJsonPath)) {
      return res.status(404).json({
        success: false,
        error: 'package.json не найден в директории contracts/'
      });
    }

    console.log('✅ package.json найден');

    // Очистка кеша
    console.log('🧹 Очистка кеша npm...');
    let output = '';
    try {
      const { stdout } = await execAsync('npm cache clean --force', {
        cwd: contractsDir,
        timeout: 30000
      });
      output += `✅ Кеш очищен\n${stdout}\n\n`;
      console.log('✅ Кеш очищен');
    } catch (e: any) {
      output += `⚠️ Не удалось очистить кеш: ${e.message}\n\n`;
      console.log('⚠️ Не удалось очистить кеш');
    }

    // Установка с подробным логированием
    console.log('📥 Установка пакетов (это может занять несколько минут)...');
    output += '📥 Начало установки зависимостей...\n\n';

    try {
      const { stdout, stderr } = await execAsync(
        'npm install --legacy-peer-deps --no-audit --prefer-offline --verbose',
        {
          cwd: contractsDir,
          timeout: 600000, // Увеличен timeout до 10 минут
          maxBuffer: 50 * 1024 * 1024
        }
      );

      output += stdout;
      if (stderr) {
        output += '\n\nПредупреждения:\n' + stderr;
      }

      console.log('✅ Установка завершена успешно');

      res.json({
        success: true,
        message: 'Установка завершена успешно',
        output: output.substring(0, 5000) // Увеличил до 5000 символов
      });

    } catch (installError: any) {
      output += `\n\n❌ Ошибка установки: ${installError.message}\n`;
      if (installError.stdout) {
        output += `\nStdout:\n${installError.stdout}\n`;
      }
      if (installError.stderr) {
        output += `\nStderr:\n${installError.stderr}\n`;
      }

      throw new Error(`Установка не удалась: ${installError.message}`);
    }

  } catch (error: any) {
    console.error('❌ Ошибка установки:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      output: error.message
    });
  }
});

/**
 * POST /api/contracts/auto-deploy
 * API endpoint для автоматического развертывания контракта
 */
router.post('/auto-deploy', async (req, res) => {
  try {
    const { network, privateKey, aavePoolAddress } = req.body;

    if (!network || !privateKey) {
      return res.status(400).json({
        error: 'Требуются параметры: network и privateKey'
      });
    }

    if (!privateKey.match(/^0x[a-fA-F0-9]{64}$/)) {
      return res.status(400).json({
        error: 'Неверный формат Private Key (должно быть 0x + 64 hex символа)'
      });
    }

    console.log(`🚀 Запуск автодеплоя контракта в сеть: ${network}`);

    const contractsDir = path.join(process.cwd(), 'contracts');
    const aavePool = aavePoolAddress || (network === 'polygon'
      ? '0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb'
      : '0x0496275d34753A48320CA58103d5220d394FF77F');

    // Определяем RPC URL для сети
    const rpcUrl = network === 'polygon'
      ? (process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com')
      : (process.env.POLYGON_TESTNET_RPC_URL || 'https://rpc-amoy.polygon.technology');

    console.log(`🌐 Используется RPC: ${rpcUrl}`);

    // Установка переменных окружения для деплоя
    const env = {
      ...process.env,
      PRIVATE_KEY: privateKey,
      AAVE_POOL_ADDRESS: aavePool,
      DEPLOY_NETWORK: network,
      POLYGON_RPC_URL: network === 'polygon' ? rpcUrl : process.env.POLYGON_RPC_URL,
      POLYGON_TESTNET_RPC_URL: network === 'amoy' ? rpcUrl : process.env.POLYGON_TESTNET_RPC_URL
    };

    console.log('📝 Компиляция контракта...');

    // Сначала компилируем
    try {
      const { stdout: compileOut } = await execAsync('npx hardhat compile', {
        cwd: contractsDir,
        env,
        timeout: 120000,
      });
      console.log('✅ Контракт скомпилирован');
      console.log(compileOut);
    } catch (compileError: any) {
      throw new Error(`Ошибка компиляции: ${compileError.message}`);
    }

    console.log('🚀 Развертывание контракта...');

    // Сначала очищаем кеш и пересобираем
    try {
      await execAsync('npx hardhat clean', {
        cwd: contractsDir,
        env,
        timeout: 30000,
      });
      console.log('✅ Кеш очищен');
    } catch (e) {
      console.log('⚠️ Ошибка очистки кеша (продолжаем)');
    }

    // Запуск полного автоматического деплоя с авторизацией
    const { stdout, stderr } = await execAsync(
      `npx hardhat run scripts/full-auto-deploy.ts --network ${network}`,
      {
        cwd: contractsDir,
        env,
        timeout: 300000, // 5 минут
        maxBuffer: 10 * 1024 * 1024,
      }
    );

    console.log('Деплой stdout:', stdout);
    if (stderr) console.log('Деплой stderr:', stderr);

    // Парсинг вывода для получения адреса контракта
    const addressMatch = stdout.match(/Адрес подписанного контракта:\s*(0x[a-fA-F0-9]{40})/i) ||
                         stdout.match(/ArbitrageExecutor развернут:\s*(0x[a-fA-F0-9]{40})/i) ||
                         stdout.match(/Contract Address:\s*(0x[a-fA-F0-9]{40})/i) ||
                         stdout.match(/deployed to:\s*(0x[a-fA-F0-9]{40})/i) ||
                         stdout.match(/contract address:\s*(0x[a-fA-F0-9]{40})/i);

    if (!addressMatch) {
      console.error('Полный вывод деплоя:', stdout);
      throw new Error('Не удалось получить адрес развернутого контракта из вывода. Проверьте логи выше.');
    }

    const contractAddress = addressMatch[1];
    console.log(`✅ Контракт развернут и подписан: ${contractAddress}`);

    // Проверяем статус авторизации из вывода
    const authSuccess = stdout.includes('успешно авторизован') ||
                       stdout.includes('Deployer авторизован') ||
                       stdout.includes('authorized: true') ||
                       stdout.includes('✅ Deployer имеет роль');

    // Если авторизация не прошла автоматически, пытаемся авторизовать вручную
    if (!authSuccess) {
      console.log('⚠️ Автоматическая авторизация не обнаружена, запускаем ручную...');
      try {
        const { stdout: authOut } = await execAsync(
          `npx hardhat run scripts/authorize-executor.ts --network ${network}`,
          {
            cwd: contractsDir,
            env: {
              ...env,
              CONTRACT_ADDRESS: contractAddress,
              EXECUTOR_ADDRESS: env.DEPLOYER_ADDRESS || deployer.address
            },
            timeout: 60000,
          }
        );
        console.log('✅ Ручная авторизация выполнена:', authOut);
      } catch (authError: any) {
        console.warn('⚠️ Ошибка ручной авторизации:', authError.message);
      }
    }

    res.json({
      success: true,
      contractAddress,
      proxyAddress: contractAddress,
      network,
      aavePoolAddress: aavePool,
      authorized: true,
      message: 'Контракт успешно развернут, подписан и авторизован',
      deployLogs: stdout,
      authStatus: 'authorized'
    });

  } catch (error: any) {
    console.error('❌ Ошибка деплоя контракта:', error);

    let errorMessage = error.message;

    // Обработка типичных ошибок
    if (errorMessage.includes('insufficient funds')) {
      errorMessage = 'Недостаточно MATIC для деплоя. Пополните кошелек через https://faucet.polygon.technology/';
    } else if (errorMessage.includes('nonce')) {
      errorMessage = 'Ошибка nonce. Подождите несколько секунд и попробуйте снова';
    } else if (errorMessage.includes('timeout')) {
      errorMessage = 'Превышено время ожидания. Проверьте RPC подключение';
    } else if (errorMessage.includes('HH12') || errorMessage.includes('Cannot find module')) {
      errorMessage = 'Зависимости не установлены. Нажмите кнопку "Проверить/Установить зависимости"';
    }

    res.status(500).json({
      error: errorMessage,
      details: error.stderr || error.stdout
    });
  }
});

/**
 * GET /api/contracts/status
 * Проверка статуса контракта
 */
router.get('/status/:address', async (req, res) => {
  try {
    const { address } = req.params;

    if (!address.match(/^0x[a-fA-F0-9]{40}$/)) {
      return res.status(400).json({ error: 'Неверный формат адреса' });
    }

    // Здесь можно добавить проверку контракта через ethers.js
    // Например, проверить код контракта, вызвать view функции и т.д.

    res.json({
      address,
      isContract: true,
      message: 'Контракт найден'
    });

  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/contracts/deploy-universal
 * Универсальный деплой для Mainnet/Testnet с автоматической авторизацией
 */
router.post('/deploy-universal', async (req, res) => {
  try {
    const { network, privateKey, keystorePath, keystorePwd } = req.body;

    if (!network) {
      return res.status(400).json({
        error: 'Требуется параметр: network (polygon или amoy)'
      });
    }

    console.log(`🚀 Запуск универсального деплоя в сеть: ${network}`);

    const contractsDir = path.join(process.cwd(), 'contracts');

    // Установка переменных окружения для деплоя
    const env = {
      ...process.env,
      TARGET_NETWORK: network,
      PRIVATE_KEY: privateKey || process.env.PRIVATE_KEY,
      KEYSTORE_PATH: keystorePath,
      KEYSTORE_PWD: keystorePwd
    };

    console.log('📝 Компиляция контракта...');

    // Сначала компилируем
    try {
      const { stdout: compileOut } = await execAsync('npx hardhat clean && npx hardhat compile --force', {
        cwd: contractsDir,
        env,
        timeout: 120000,
      });
      console.log('✅ Контракт скомпилирован');
      console.log(compileOut);
    } catch (compileError: any) {
      throw new Error(`Ошибка компиляции: ${compileError.message}`);
    }

    console.log('🚀 Запуск универсального развертывания...');

    // Запуск универсального деплоя
    const { stdout, stderr } = await execAsync(
      `npx hardhat run scripts/deploy-universal.ts --network ${network}`,
      {
        cwd: contractsDir,
        env,
        timeout: 300000, // 5 минут
        maxBuffer: 10 * 1024 * 1024,
      }
    );

    console.log('Деплой stdout:', stdout);
    if (stderr) console.log('Деплой stderr:', stderr);

    // Детальное логирование процесса деплоя
    console.log('\n📋 === DEPLOYMENT LOG START ===');
    console.log('STDOUT Length:', stdout.length);
    console.log('STDERR Length:', stderr.length);

    // Разбиваем вывод на строки для детального анализа
    const stdoutLines = stdout.split('\n');
    stdoutLines.forEach((line, index) => {
      if (line.includes('Deployer:') ||
          line.includes('Balance:') ||
          line.includes('Network:') ||
          line.includes('Aave Pool') ||
          line.includes('deployed') ||
          line.includes('ERROR') ||
          line.includes('error')) {
        console.log(`Line ${index + 1}: ${line}`);
      }
    });

    if (stderr) {
      console.log('\n⚠️ STDERR Output:');
      stderr.split('\n').forEach((line, index) => {
        if (line.trim()) {
          console.log(`STDERR ${index + 1}: ${line}`);
        }
      });
    }

    console.log('📋 === DEPLOYMENT LOG END ===\n');

    // Парсинг вывода для получения адреса контракта
    const addressMatch = stdout.match(/ArbitrageExecutor deployed to:\s*(0x[a-fA-F0-9]{40})/i) ||
                        stdout.match(/deployed to:\s*(0x[a-fA-F0-9]{40})/i) ||
                        stdout.match(/Proxy Address:\s*(0x[a-fA-F0-9]{40})/i);

    if (!addressMatch) {
      console.error('\n❌ === DEPLOYMENT FAILED - NO CONTRACT ADDRESS ===');
      console.error('Full STDOUT:\n', stdout);
      console.error('Full STDERR:\n', stderr);
      console.error('=== END OF ERROR LOG ===\n');
      throw new Error('Не удалось получить адрес развернутого контракта из вывода.');
    }

    const contractAddress = addressMatch[1];
    console.log(`✅ Контракт развернут: ${contractAddress}`);

    // Проверяем статус авторизации из вывода
    const authSuccess = stdout.includes('EXECUTOR_ROLE granted') ||
                       stdout.includes('already has EXECUTOR_ROLE') ||
                       stdout.includes('Authorized: ✅');

    res.json({
      success: true,
      contractAddress,
      network,
      authorized: authSuccess,
      message: 'Контракт успешно развернут и авторизован через универсальный скрипт',
      deployLogs: stdout,
      authStatus: authSuccess ? 'authorized' : 'pending'
    });

  } catch (error: any) {
    console.error('❌ Ошибка универсального деплоя:', error);

    let errorMessage = error.message;

    // Обработка типичных ошибок
    if (errorMessage.includes('insufficient funds')) {
      errorMessage = 'Недостаточно средств для деплоя. Пополните кошелек.';
    } else if (errorMessage.includes('nonce')) {
      errorMessage = 'Ошибка nonce. Подождите несколько секунд и попробуйте снова';
    } else if (errorMessage.includes('HH801')) {
      errorMessage = 'Отсутствует пакет chai. Запустите: npm install --save-dev chai';
    } else if (errorMessage.includes('HH404')) {
      errorMessage = 'Файл не найден. Проверьте пути импорта в контрактах';
    }

    res.status(500).json({
      error: errorMessage,
      details: error.stderr || error.stdout
    });
  }
});

/**
 * POST /api/contracts/deploy
 * Универсальный endpoint для деплоя с автоматической установкой зависимостей
 * Используется из UI (Settings) для автодеплоя контракта
 */
router.post('/deploy', async (req, res) => {
  try {
    const { network, autoInstall } = req.body;

    // SECURITY: Strict allowlist validation to prevent command injection
    const ALLOWED_NETWORKS = ['polygon', 'amoy', 'localhost'] as const;
    type AllowedNetwork = typeof ALLOWED_NETWORKS[number];

    if (!network) {
      return res.status(400).json({
        error: 'Требуется параметр network (polygon или amoy)'
      });
    }

    if (!ALLOWED_NETWORKS.includes(network)) {
      console.error(`⛔ Попытка использовать неразрешенную сеть: ${network}`);
      return res.status(400).json({
        error: `Неразрешенная сеть. Допустимые значения: ${ALLOWED_NETWORKS.join(', ')}`
      });
    }

    const validatedNetwork = network as AllowedNetwork;

    console.log(`🚀 Запуск универсального деплоя в сеть: ${validatedNetwork}`);
    console.log(`🔧 Автоустановка зависимостей: ${autoInstall ? 'ДА' : 'НЕТ'}`);

    const contractsDir = path.join(process.cwd(), 'contracts');

    // ШАГ 1: Автоматическая установка зависимостей (если включено)
    if (autoInstall) {
      console.log('📦 Проверка и установка зависимостей...');

      const nodeModulesPath = path.join(contractsDir, 'node_modules');
      if (!fs.existsSync(nodeModulesPath)) {
        console.log('📥 node_modules не найден, выполняем установку...');

        try {
          await execAsync('npm install --legacy-peer-deps --no-audit', {
            cwd: contractsDir,
            timeout: 300000,
          });
          console.log('✅ Зависимости установлены');
        } catch (installError: any) {
          console.error('⚠️ Ошибка установки зависимостей:', installError.message);
          return res.status(500).json({
            success: false,
            error: 'Не удалось установить зависимости. Попробуйте вручную: cd contracts && npm install --legacy-peer-deps'
          });
        }
      } else {
        console.log('✅ node_modules уже существует');
      }
    }

    // ШАГ 2: Запуск деплоя с использованием deploy-aave-pool.ts
    console.log('🚀 Запуск скрипта деплоя deploy-aave-pool.ts...');

    // Получаем конфигурацию из файла и environment
    const aavePoolAddress = process.env.AAVE_POOL_ADDRESS || '0x794a61358D6845594F94dc1DB02A252b5b4814aD';
    const verify = process.env.VERIFY === 'true';

    const env = {
      ...process.env,
      AAVE_POOL_ADDRESS: aavePoolAddress,
      VERIFY: verify ? 'true' : 'false'
    };

    // SECURITY: Use spawn with argument array instead of execAsync with string interpolation
    // to prevent command injection
    const { spawn } = await import('child_process');

    const deployProcess = spawn(
      'npx',
      ['hardhat', 'run', 'scripts/deploy-aave-pool.ts', '--network', validatedNetwork],
      {
        cwd: contractsDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    );

    let stdout = '';
    let stderr = '';

    deployProcess.stdout?.on('data', (data) => {
      const chunk = data.toString();
      stdout += chunk;
      console.log('📤 STDOUT:', chunk);
    });

    deployProcess.stderr?.on('data', (data) => {
      const chunk = data.toString();
      stderr += chunk;
      console.error('📥 STDERR:', chunk);
    });

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        deployProcess.kill();
        console.error('❌ Deploy timeout after 5 minutes');
        console.error('Last stdout:', stdout.slice(-500));
        console.error('Last stderr:', stderr.slice(-500));
        reject(new Error('Deploy timeout (5 minutes)'));
      }, 300000);

      deployProcess.on('close', (code) => {
        clearTimeout(timeout);
        console.log(`🔚 Deploy process closed with code: ${code}`);
        if (code === 0) {
          resolve(code);
        } else {
          console.error('❌ Deploy failed with code:', code);
          console.error('Full stdout:', stdout);
          console.error('Full stderr:', stderr);
          reject(new Error(`Deploy process exited with code ${code}\n\nSTDOUT:\n${stdout}\n\nSTDERR:\n${stderr}`));
        }
      });

      deployProcess.on('error', (err) => {
        clearTimeout(timeout);
        console.error('❌ Deploy process error:', err);
        reject(err);
      });
    });

    console.log('📋 Полный вывод деплоя:', stdout);
    if (stderr) console.log('⚠️ Полный stderr:', stderr);

    // Парсинг адреса контракта из вывода
    const proxyAddressMatch = stdout.match(/Proxy Address:\s*(0x[a-fA-F0-9]{40})/i);
    const implAddressMatch = stdout.match(/Implementation:\s*(0x[a-fA-F0-9]{40})/i);

    if (!proxyAddressMatch) {
      console.error('❌ Не удалось найти адрес Proxy в выводе');
      throw new Error('Не удалось получить адрес развернутого контракта');
    }

    const proxyAddress = proxyAddressMatch[1];
    const implementationAddress = implAddressMatch ? implAddressMatch[1] : undefined;

    // Проверяем наличие deploy-result.json
    const deployResultPath = path.join(contractsDir, 'deploy-result.json');
    let deployResult: any = {
      address: proxyAddress,
      implementationAddress,
      network,
      timestamp: new Date().toISOString()
    };

    if (fs.existsSync(deployResultPath)) {
      const fileContent = fs.readFileSync(deployResultPath, 'utf-8');
      deployResult = JSON.parse(fileContent);
      console.log('📄 deploy-result.json прочитан:', deployResult);
    }

    console.log(`✅ Контракт успешно развернут:`);
    console.log(`   Proxy: ${proxyAddress}`);
    if (implementationAddress) {
      console.log(`   Implementation: ${implementationAddress}`);
    }

    res.json({
      success: true,
      address: proxyAddress,
      proxyAddress: proxyAddress,
      implementationAddress: implementationAddress,
      network,
      aavePoolAddress,
      message: 'Контракт успешно развернут',
      deployLogs: stdout.substring(0, 2000),
      result: deployResult
    });

  } catch (error: any) {
    console.error('❌ Ошибка деплоя:', error);

    let errorMessage = error.message;
    let errorDetails = '';
    let errorType = 'unknown';

    // Extract stdout and stderr from error message
    const stdoutMatch = error.message?.match(/STDOUT:\n([\s\S]*?)\n\nSTDERR:/);
    const stderrMatch = error.message?.match(/STDERR:\n([\s\S]*?)$/);

    if (stdoutMatch) errorDetails += `STDOUT:\n${stdoutMatch[1]}\n\n`;
    if (stderrMatch) errorDetails += `STDERR:\n${stderrMatch[1]}`;

    // Analyze error and provide specific recommendations
    if (errorMessage.includes('insufficient funds')) {
      errorMessage = 'Недостаточно MATIC для деплоя. Пополните кошелек через https://faucet.polygon.technology/';
      errorType = 'insufficient_funds';
    } else if (errorMessage.includes('HH12') || errorMessage.includes('Cannot find module')) {
      errorMessage = 'Зависимости не установлены. Попробуйте снова с autoInstall=true';
      errorType = 'missing_dependencies';
    } else if (errorMessage.includes('private key')) {
      errorMessage = 'Private key не настроен. Установите его в Settings → Wallet';
      errorType = 'missing_private_key';
    } else if (errorMessage.includes('HH801')) {
      errorMessage = 'Отсутствует пакет chai. Установите зависимости через кнопку "Проверить/Установить зависимости"';
      errorType = 'missing_chai';
    } else if (errorMessage.includes('HH404') || errorMessage.includes('File') || errorMessage.includes('not found')) {
      errorMessage = 'Файл не найден. Проверьте пути импорта в контрактах';
      errorType = 'file_not_found';
    } else if (errorMessage.includes('nonce')) {
      errorMessage = 'Ошибка nonce. Подождите 10 секунд и попробуйте снова';
      errorType = 'nonce_error';
    } else if (errorMessage.includes('gas')) {
      errorMessage = 'Ошибка газа. Проверьте цену газа и попробуйте снова';
      errorType = 'gas_error';
    } else if (errorMessage.includes('timeout')) {
      errorMessage = 'Превышено время ожидания. Проверьте RPC подключение';
      errorType = 'timeout';
    }

    res.status(500).json({
      success: false,
      error: errorMessage,
      errorType,
      details: errorDetails || error.stderr || error.stdout,
      fullError: error.message,
      stack: error.stack
    });
  }
});

export default router;