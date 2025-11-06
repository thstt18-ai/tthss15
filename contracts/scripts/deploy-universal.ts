
import { ethers, upgrades, run } from "hardhat";
import * as fs from "fs-extra";
import * as path from "path";

const NETWORK = process.env.TARGET_NETWORK || "polygon"; // mainnet | polygon | amoy | sepolia
const KEYSTORE = process.env.KEYSTORE_PATH || path.join(__dirname, "..", "..", "secrets", "keystore.json");
const KEYSTORE_PWD = process.env.KEYSTORE_PWD || "";

async function main() {
  console.log("🚀 Universal Deployment Script");
  console.log(`📍 Target Network: ${NETWORK}`);
  console.log(`🔐 Keystore Path: ${KEYSTORE}\n`);

  // Загрузка кошелька
  let signer;
  
  if (fs.existsSync(KEYSTORE) && KEYSTORE_PWD) {
    console.log("🔓 Loading wallet from keystore...");
    const json = await fs.readFile(KEYSTORE, "utf8");
    const wallet = await ethers.Wallet.fromEncryptedJson(json, KEYSTORE_PWD);
    signer = wallet.connect(ethers.provider);
  } else {
    console.log("🔓 Using default signer from hardhat...");
    [signer] = await ethers.getSigners();
  }

  console.log("📍 Deployer:", signer.address);
  const balance = await ethers.provider.getBalance(signer.address);
  console.log("💰 Balance:", ethers.formatEther(balance), "ETH/MATIC\n");

  if (balance < ethers.parseEther("0.1")) {
    console.warn("⚠️ Warning: Low balance! Minimum 0.1 recommended for deployment.\n");
  }

  // Получаем chainId и определяем адреса
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  
  let poolAddressProvider: string;
  let trustedForwarder: string;
  
  if (chainId === 137) {
    // Polygon Mainnet
    poolAddressProvider = "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb";
    trustedForwarder = "0x86C80a8aa58e0A4fa09A69624c31Ab2a6CAD56b8";
  } else if (chainId === 80002) {
    // Polygon Amoy Testnet
    poolAddressProvider = "0x0496275d34753A48320CA58103d5220d394FF77F";
    trustedForwarder = "0xd8253782c45a12053594b9deB72d8e8aB9Cc8bc7";
  } else {
    throw new Error(`❌ Unsupported network: chainId ${chainId}`);
  }

  console.log(`🌐 Chain ID: ${chainId}`);
  console.log(`📋 Aave Pool Provider: ${poolAddressProvider}`);
  console.log(`🔐 Trusted Forwarder: ${trustedForwarder}\n`);

  // 1. Деплой ArbitrageExecutor
  console.log("📝 Deploying ArbitrageExecutor...");
  const ArbFactory = await ethers.getContractFactory("ArbitrageExecutor", signer);
  
  const arb = await ArbFactory.deploy(poolAddressProvider);
  await arb.waitForDeployment();
  
  const arbAddr = await arb.getAddress();
  console.log("✅ ArbitrageExecutor deployed:", arbAddr);

  // Инициализация контракта
  console.log("🔧 Initializing ArbitrageExecutor...");
  const usdcAddress = chainId === 137 
    ? "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174" // USDC Mainnet
    : "0x41e94eb019c0762f9bfcf9fb1e58725bfb0e7582"; // USDC Amoy
  
  const pausers = [signer.address];
  
  const initTx = await arb.initialize(poolAddressProvider, usdcAddress, pausers);
  await initTx.wait();
  console.log("✅ ArbitrageExecutor initialized");

  // Установка Trusted Forwarder
  console.log("🔐 Setting Trusted Forwarder...");
  const setForwarderTx = await arb.setTrustedForwarder(trustedForwarder);
  await setForwarderTx.wait();
  console.log("✅ Trusted Forwarder set\n");

  // 2. Grant EXECUTOR_ROLE to deployer
  console.log("🔐 Granting EXECUTOR_ROLE to deployer...");
  try {
    const isApproved = await arb.approvedExecutors(signer.address);
    
    if (!isApproved) {
      const authTx = await arb.addExecutor(signer.address);
      await authTx.wait();
      console.log("✅ EXECUTOR_ROLE granted to", signer.address);
    } else {
      console.log("✅ Deployer already has EXECUTOR_ROLE");
    }
  } catch (error: any) {
    console.warn("⚠️ Could not grant EXECUTOR_ROLE:", error.message);
  }

  // 3. Auto-verify (если не localhost)
  if (!["localhost", "hardhat", "31337"].includes(String(chainId))) {
    console.log("\n📝 Verifying contract on block explorer...");
    try {
      await run("verify:verify", { 
        address: arbAddr, 
        constructorArguments: [poolAddressProvider] 
      });
      console.log("✅ Contract verified");
    } catch (e: any) {
      console.log("⚠️ Verification skipped:", e.message);
    }
  }

  // 4. Сохранение адресов
  const deploymentData = {
    network: NETWORK,
    chainId,
    timestamp: new Date().toISOString(),
    contracts: {
      ArbitrageExecutor: arbAddr,
      poolAddressProvider,
      trustedForwarder,
      usdc: usdcAddress
    },
    deployer: signer.address,
    authorized: true
  };

  const outputPath = path.join(__dirname, "..", `deployed-${NETWORK}-${chainId}.json`);
  await fs.writeJSON(outputPath, deploymentData, { spaces: 2 });
  console.log("\n✅ Deployment data saved:", outputPath);

  // Обновление .env файлов
  console.log("\n📝 Updating .env files...");
  const envPath = path.join(__dirname, "..", ".env");
  let envContent = "";
  
  if (fs.existsSync(envPath)) {
    envContent = await fs.readFile(envPath, "utf8");
    if (envContent.includes("ARBITRAGE_EXECUTOR_ADDRESS=")) {
      envContent = envContent.replace(
        /ARBITRAGE_EXECUTOR_ADDRESS=.*/,
        `ARBITRAGE_EXECUTOR_ADDRESS=${arbAddr}`
      );
    } else {
      envContent += `\nARBITRAGE_EXECUTOR_ADDRESS=${arbAddr}\n`;
    }
  } else {
    envContent = `ARBITRAGE_EXECUTOR_ADDRESS=${arbAddr}\n`;
  }
  
  await fs.writeFile(envPath, envContent);
  console.log("✅ contracts/.env updated");

  // Корневой .env
  const rootEnvPath = path.join(__dirname, "..", "..", ".env");
  let rootEnvContent = "";
  
  if (fs.existsSync(rootEnvPath)) {
    rootEnvContent = await fs.readFile(rootEnvPath, "utf8");
    if (rootEnvContent.includes("ARBITRAGE_CONTRACT=")) {
      rootEnvContent = rootEnvContent.replace(
        /ARBITRAGE_CONTRACT=.*/,
        `ARBITRAGE_CONTRACT=${arbAddr}`
      );
    } else {
      rootEnvContent += `\nARBITRAGE_CONTRACT=${arbAddr}\n`;
    }
  } else {
    rootEnvContent = `ARBITRAGE_CONTRACT=${arbAddr}\n`;
  }
  
  await fs.writeFile(rootEnvPath, rootEnvContent);
  console.log("✅ root .env updated");

  console.log("\n🎉 DEPLOYMENT COMPLETE!");
  console.log("=" .repeat(60));
  console.log(`Network: ${NETWORK} (Chain ID: ${chainId})`);
  console.log(`ArbitrageExecutor: ${arbAddr}`);
  console.log(`Deployer: ${signer.address}`);
  console.log(`Authorized: ✅`);
  console.log("=" .repeat(60));

  return deploymentData;
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\n❌ DEPLOYMENT FAILED:\n", error);
    process.exit(1);
  });
