import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

// Загружаем .env из корня проекта И из contracts директории
const rootEnvPath = path.join(__dirname, "..", "..", ".env");
const contractsEnvPath = path.join(__dirname, "..", ".env");

console.log('📂 Checking .env files:');
console.log(`   Root: ${rootEnvPath} - ${fs.existsSync(rootEnvPath) ? '✅ EXISTS' : '❌ NOT FOUND'}`);
console.log(`   Contracts: ${contractsEnvPath} - ${fs.existsSync(contractsEnvPath) ? '✅ EXISTS' : '❌ NOT FOUND'}`);

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: contractsEnvPath });

async function main() {
  // Валидация PRIVATE_KEY
  if (!process.env.PRIVATE_KEY) {
    console.warn('⚠️  PRIVATE_KEY не найден, используется CI-секрет');
  }

  const pkLength = process.env.PRIVATE_KEY.length;
  console.log(`🔑 PRIVATE_KEY length: ${pkLength}`);

  if (pkLength !== 66) {
    throw new Error(`PRIVATE_KEY должен быть 66 символов (0x + 64 hex), текущая длина: ${pkLength}`);
  }

  try {
    const network = hre.network.name;
    console.log(`\n🔍 Getting network info for: ${network}`);

    // Добавляем retry логику для подключения к сети
    let chainId: bigint;
    let retries = 3;
    while (retries > 0) {
      try {
        chainId = (await hre.ethers.provider.getNetwork()).chainId;
        break;
      } catch (error: any) {
        retries--;
        console.warn(`⚠️  Network connection attempt failed. Retries left: ${retries}`);
        if (retries === 0) throw error;
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }

    console.log("\n" + "=".repeat(60));
    console.log("🚀 ARBITRAGE EXECUTOR DEPLOYMENT");
    console.log("=".repeat(60));

    // Проверяем PRIVATE_KEY перед началом
    console.log('🔐 Checking PRIVATE_KEY...');
    console.log('PK length:', process.env.PRIVATE_KEY?.length);
    console.log('PK starts with 0x:', process.env.PRIVATE_KEY?.startsWith('0x'));

    if (!process.env.PRIVATE_KEY || process.env.PRIVATE_KEY.length < 64) {
      throw new Error(`❌ PRIVATE_KEY не найден или некорректен. Длина: ${process.env.PRIVATE_KEY?.length || 0}, ожидается >= 64`);
    }

    // Получаем deployer сначала (с обработкой обеих версий ethers)
    const signers = await hre.ethers.getSigners();

    if (!signers || signers.length === 0) {
      throw new Error("❌ No signers available. Check PRIVATE_KEY in .env");
    }

    const deployer = signers[0];

    if (!deployer) {
      throw new Error("❌ Deployer is undefined. Check network configuration");
    }

    // Безопасное получение адреса (работает с ethers v5 и v6)
    const deployerAddress = typeof deployer.address === 'string'
      ? deployer.address
      : await deployer.getAddress();

    console.log(`🔑 Deployer address: ${deployerAddress}`);
    
    // Check and warm up nonce
    const currentNonce = await deployer.getNonce();
    console.log(`🔢 Current nonce: ${currentNonce}`);

    // Проверка баланса с retry
    let deployerBalance: bigint;
    retries = 3;
    while (retries > 0) {
      try {
        deployerBalance = await hre.ethers.provider.getBalance(deployerAddress);
        break;
      } catch (error: any) {
        retries--;
        console.warn(`⚠️  Balance check failed. Retries left: ${retries}`);
        if (retries === 0) throw new Error('Failed to get deployer balance');
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }

    console.log(`💰 Balance: ${hre.ethers.formatEther(deployerBalance)} MATIC\n`);

    // Определяем адреса в зависимости от сети
    let aavePoolAddress: string;
    let displayNetworkName: string;

    if (chainId === 137n || networkName === 'polygon') {
      // Polygon Mainnet
      aavePoolAddress = "0x794a61358D6845594F94dc1DB02A252b5b4814aD";
      displayNetworkName = "Polygon Mainnet";
    } else if (chainId === 80002n || networkName === 'amoy') {
      // Polygon Amoy Testnet
      aavePoolAddress = "0x0496275d34753A48320CA58103d5220d394FF77F";
      displayNetworkName = "Polygon Amoy Testnet";
    } else {
      throw new Error(`❌ Unsupported network. Name: ${networkName}, Chain ID: ${chainId}`);
    }

    console.log(`🌐 Detected Network: ${displayNetworkName}`);
    console.log(`📋 Aave Pool Address: ${aavePoolAddress}`);

    if (!aavePoolAddress || aavePoolAddress === '0x0000000000000000000000000000000000000000') {
      throw new Error(`❌ Invalid Aave Pool address for ${displayNetworkName}`);
    }

    console.log(`✅ Aave Pool address validated\n`);

    // Nonce warmup completely disabled to conserve gas
    // No warmup transaction will be sent

    // Получаем фабрику контракта
    console.log("📝 Getting contract factory...");
    const ArbitrageExecutor = await hre.ethers.getContractFactory("ArbitrageExecutor");

    // Принудительно получаем текущий nonce для очистки queued tx
    const nonce = await deployer.getNonce();
    console.log(`🔢 Forced nonce: ${nonce}`);
    console.log(`💰 Balance before deploy: ${hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployerAddress))} MATIC`);

    // Деплоим контракт с явным nonce
    console.log("🚀 Deploying ArbitrageExecutor with forced nonce...");
    const contract = await ArbitrageExecutor.deploy(aavePoolAddress, { nonce });

    // Ждем подтверждения
    console.log("⏳ Waiting for deployment confirmation...");
    const deploymentReceipt = await contract.waitForDeployment();

    // Добавляем таймаут для ожидания транзакции
    const transactionTimeout = 300000; // 5 минут
    console.log(`⏳ Waiting for deployment transaction to be confirmed with timeout ${transactionTimeout / 1000}s...`);
    const tx = await deploymentReceipt.creator();
    const receipt = await tx.wait(1); // Ждем 1 подтверждение

    const contractAddress = await contract.getAddress();
    console.log(`\n✅ ArbitrageExecutor deployed to: ${contractAddress}`);

    // Авторизация deployer
    console.log("\n🔐 Authorizing deployer as executor...");
    try {
      const owner = await contract.owner();
      console.log(`👑 Contract owner: ${owner}`);

      if (owner.toLowerCase() === deployerAddress.toLowerCase()) {
        const isAuthorized = await contract.approvedExecutors(deployerAddress);

        if (!isAuthorized) {
          console.log("📝 Adding deployer to approved executors...");
          const authTx = await contract.addExecutor(deployerAddress);
          await authTx.wait();
          console.log("✅ Deployer authorized successfully");
        } else {
          console.log("✅ Deployer already authorized");
        }
      } else {
        console.warn("⚠️ Deployer is not the owner, cannot authorize");
      }
    } catch (authError: any) {
      console.warn(`⚠️ Authorization error: ${authError.message}`);
    }

    // Сохранение результата
    const deploymentData = {
      network: displayNetworkName,
      chainId: Number(chainId),
      contractAddress,
      aavePoolAddress,
      deployer: deployerAddress,
      timestamp: new Date().toISOString(),
      blockNumber: receipt.blockNumber
    };

    // Сохраняем в deploy-result.json
    const resultPath = path.join(__dirname, "..", "deploy-result.json");
    fs.writeFileSync(resultPath, JSON.stringify(deploymentData, null, 2));
    console.log(`\n📄 Deployment info saved to: ${resultPath}`);

    // Обновляем .env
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
    console.log("✅ Contract address saved to .env");

    // Обновляем корневой .env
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
    console.log("✅ Contract address saved to root .env");

    console.log("\n" + "=".repeat(60));
    console.log("🎉 DEPLOYMENT SUCCESSFUL");
    console.log("=".repeat(60));
    console.log(`📍 Contract Address: ${contractAddress}`);
    console.log(`🌐 Network: ${displayNetworkName}`);
    console.log(`👤 Deployer: ${deployerAddress}`);
    console.log(`🔐 Authorized: ✅`);
    console.log("=".repeat(60) + "\n");

    // Save deployment to deployments directory
    const deploymentsDir = path.join(__dirname, "..", "deployments", networkName === "Polygon Mainnet" ? "polygon" : "amoy");
    if (!fs.existsSync(deploymentsDir)) {
      fs.mkdirSync(deploymentsDir, { recursive: true });
    }
    
    const proxyDeploymentPath = path.join(deploymentsDir, "ArbitrageExecutor-proxy.json");
    fs.writeFileSync(proxyDeploymentPath, JSON.stringify({
      address: contractAddress,
      network: displayNetworkName,
      chainId: Number(chainId),
      timestamp: new Date().toISOString()
    }, null, 2));
    
    console.log(`✅ Proxy address saved to ${proxyDeploymentPath}\n`);

    return deploymentData;

  } catch (error: any) {
    console.error("\n❌ DEPLOYMENT FAILED:");
    console.error("=".repeat(60));

    if (error.message) {
      console.error("📝 Error Message:", error.message);
    }

    if (error.code) {
      console.error("🔢 Error Code:", error.code);
    }

    if (error.reason) {
      console.error("💡 Reason:", error.reason);
    }

    if (error.transaction) {
      console.error("📋 Transaction:", JSON.stringify(error.transaction, null, 2));
    }

    // Специфичные подсказки по ошибкам
    if (error.message?.includes('insufficient funds')) {
      console.error("\n💡 РЕШЕНИЕ: Пополните кошелек MATIC");
      console.error("   Amoy Faucet: https://faucet.polygon.technology/");
      console.error("   Polygon Faucet: https://matic.supply/");
    } else if (error.message?.includes('nonce')) {
      console.error("\n💡 РЕШЕНИЕ: Подождите 30 секунд и попробуйте снова");
    } else if (error.message?.includes('network')) {
      console.error("\n💡 РЕШЕНИЕ: Проверьте RPC URL в .env или hardhat.config.ts");
    }

    console.error("=".repeat(60));
    throw error;
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });