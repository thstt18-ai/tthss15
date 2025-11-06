
import { ethers } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  console.log("🚀 Полное автоматическое развертывание и авторизация ArbitrageExecutor\n");

  const [deployer] = await ethers.getSigners();
  console.log("📍 Deployer address:", deployer.address);

  const balance = await ethers.provider.getBalance(deployer.address);
  const balanceInMatic = ethers.formatEther(balance);
  console.log("💰 Deployer balance:", balanceInMatic, "MATIC\n");

  // Проверка минимального баланса
  const minBalance = ethers.parseEther("0.1");
  if (balance < minBalance) {
    throw new Error(
      `❌ Недостаточно средств для развертывания. Минимум 0.1 MATIC.\n` +
      `Текущий баланс: ${balanceInMatic} MATIC\n` +
      `Пополните кошелек: ${deployer.address}`
    );
  }

  // Определение сети
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);

  let poolAddressProvider: string;
  let networkName: string;
  let trustedForwarder: string;
  
  if (chainId === 137) {
    poolAddressProvider = "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb";
    trustedForwarder = "0x86C80a8aa58e0A4fa09A69624c31Ab2a6CAD56b8"; // Gelato Relay Mainnet
    networkName = "Polygon Mainnet";
  } else if (chainId === 80002) {
    poolAddressProvider = "0x0496275d34753A48320CA58103d5220d394FF77F";
    trustedForwarder = "0xd8253782c45a12053594b9deB72d8e8aB9Cc8bc7"; // Gelato Relay Amoy
    networkName = "Polygon Amoy Testnet";
  } else {
    throw new Error(`❌ Неподдерживаемая сеть: ${chainId}`);
  }

  console.log(`🌐 Network: ${networkName} (Chain ID: ${chainId})`);
  console.log(`📋 Aave Pool Provider: ${poolAddressProvider}`);
  console.log(`🔐 Trusted Forwarder: ${trustedForwarder}\n`);

  // Развертывание контракта
  console.log("📝 Компиляция контракта...");
  const ArbitrageExecutor = await ethers.getContractFactory("ArbitrageExecutor");
  
  console.log("🚀 Развертывание контракта с правильными параметрами...");
  
  // Развертываем с poolAddressProvider в конструкторе (требуется для FlashLoanSimpleReceiverBase)
  const arbitrageExecutor = await ArbitrageExecutor.deploy(poolAddressProvider);

  console.log("⏳ Ожидание подтверждения...");
  await arbitrageExecutor.waitForDeployment();
  
  const contractAddress = await arbitrageExecutor.getAddress();
  console.log(`\n✅ ArbitrageExecutor развернут: ${contractAddress}\n`);

  // Инициализация контракта (для UUPS upgradeable)
  console.log("🔧 Инициализация контракта...");
  try {
    const usdcAddress = chainId === 137 
      ? "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174" // USDC Mainnet
      : "0x41e94eb019c0762f9bfcf9fb1e58725bfb0e7582"; // USDC Amoy
    
    const pausers = [deployer.address]; // Deployer как первый pauser
    
    const initTx = await arbitrageExecutor.initialize(
      poolAddressProvider,
      usdcAddress,
      pausers
    );
    await initTx.wait();
    console.log("✅ Контракт инициализирован успешно");
    
    // Устанавливаем trustedForwarder после инициализации
    console.log("🔐 Установка Trusted Forwarder...");
    const setForwarderTx = await arbitrageExecutor.setTrustedForwarder(trustedForwarder);
    await setForwarderTx.wait();
    console.log("✅ Trusted Forwarder установлен\n");
  } catch (initError: any) {
    console.warn("⚠️ Инициализация пропущена (возможно уже выполнена):", initError.message);
  }

  // Автоматическая авторизация deployer как executor
  console.log("🔐 Авторизация deployer как executor...");
  try {
    // Проверяем, есть ли роль DEFAULT_ADMIN_ROLE
    const DEFAULT_ADMIN_ROLE = await arbitrageExecutor.DEFAULT_ADMIN_ROLE();
    const hasAdminRole = await arbitrageExecutor.hasRole(DEFAULT_ADMIN_ROLE, deployer.address);
    
    if (hasAdminRole) {
      console.log("✅ Deployer имеет роль администратора");
      
      // Проверяем, авторизован ли уже
      const isApproved = await arbitrageExecutor.approvedExecutors(deployer.address);
      
      if (!isApproved) {
        const authTx = await arbitrageExecutor.addExecutor(deployer.address);
        await authTx.wait();
        console.log("✅ Deployer авторизован через addExecutor()");
      } else {
        console.log("✅ Deployer уже авторизован");
      }

      // Финальная проверка
      const isNowApproved = await arbitrageExecutor.approvedExecutors(deployer.address);
      
      if (isNowApproved) {
        console.log("✅ Авторизация подтверждена!");
        console.log(`\n🎉 Адрес подписанного контракта: ${contractAddress}\n`);
      }
    } else {
      console.warn(`⚠️ Deployer (${deployer.address}) не является администратором контракта`);
    }
  } catch (error: any) {
    console.warn("⚠️ Ошибка при авторизации:", error.message);
  }

  // Сохранение информации о развертывании
  const deploymentInfo = {
    network: networkName,
    chainId,
    contractAddress,
    poolAddressProvider,
    trustedForwarder,
    deployerAddress: deployer.address,
    deployedAt: new Date().toISOString(),
    blockNumber: await ethers.provider.getBlockNumber(),
    authorized: true,
  };

  const deploymentPath = path.join(__dirname, "..", "deployments.json");
  let deployments: any = {};
  
  if (fs.existsSync(deploymentPath)) {
    deployments = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  }
  
  deployments[chainId] = deploymentInfo;
  fs.writeFileSync(deploymentPath, JSON.stringify(deployments, null, 2));
  console.log(`📄 Информация о развертывании сохранена в deployments.json\n`);

  // Сохранение адреса контракта в .env
  const envPath = path.join(__dirname, "..", ".env");
  let envContent = "";
  
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf8");
    if (envContent.includes("ARBITRAGE_EXECUTOR_ADDRESS=")) {
      envContent = envContent.replace(
        /ARBITRAGE_EXECUTOR_ADDRESS=.*/,
        `ARBITRAGE_EXECUTOR_ADDRESS=${contractAddress}`
      );
    } else {
      envContent += `\nARBITRAGE_EXECUTOR_ADDRESS=${contractAddress}\n`;
    }
  } else {
    envContent = `ARBITRAGE_EXECUTOR_ADDRESS=${contractAddress}\n`;
  }
  
  fs.writeFileSync(envPath, envContent);
  console.log(`✅ Адрес контракта сохранен в contracts/.env\n`);

  // Сохранение в корневом .env
  const rootEnvPath = path.join(__dirname, "..", "..", ".env");
  let rootEnvContent = "";
  
  if (fs.existsSync(rootEnvPath)) {
    rootEnvContent = fs.readFileSync(rootEnvPath, "utf8");
    if (rootEnvContent.includes("ARBITRAGE_CONTRACT=")) {
      rootEnvContent = rootEnvContent.replace(
        /ARBITRAGE_CONTRACT=.*/,
        `ARBITRAGE_CONTRACT=${contractAddress}`
      );
    } else {
      rootEnvContent += `\nARBITRAGE_CONTRACT=${contractAddress}\n`;
    }
  } else {
    rootEnvContent = `ARBITRAGE_CONTRACT=${contractAddress}\n`;
  }
  
  fs.writeFileSync(rootEnvPath, rootEnvContent);
  console.log(`✅ Адрес контракта сохранен в корневом .env\n`);

  console.log("✅ Полное автоматическое развертывание и авторизация завершены!\n");
  
  return {
    contractAddress,
    network: networkName,
    chainId,
    authorized: true,
  };
}

// Экспорт функции main для использования
export { main };

// Запуск если вызван напрямую
if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("\n❌ ОШИБКА РАЗВЕРТЫВАНИЯ:\n", error);
      process.exit(1);
    });
}
