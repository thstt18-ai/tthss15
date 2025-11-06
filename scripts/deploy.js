const { ethers, run, network } = require("hardhat");

async function main() {
  const networkName = network.name;
  
  console.log(`🚀 Deploying to ${networkName}...`);
  console.log(`📍 Chain ID: ${network.config.chainId}`);

  const [deployer] = await ethers.getSigners();
  console.log(`👤 Deployer: ${deployer.address}`);
  
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`💰 Balance: ${ethers.formatEther(balance)} ETH`);

  if (balance === 0n) {
    throw new Error("❌ Deployer has no funds!");
  }

  let contractName;
  let constructorArgs = [];

  if (process.argv.includes("--bridge")) {
    if (networkName !== "ethereumMainnet") {
      throw new Error(`❌ BridgeSwap поддерживается только на Ethereum Mainnet. На Polygon бридж не нужен.`);
    }
    
    contractName = "BridgeSwap";
    const ROOT_CHAIN_MANAGER = "0xA0c68C638235ee32657e8f720a23ceC1bFc77C77";
    const ERC20_PREDICATE = "0x40ec5B33f54e0E8A33A975908C5BA1c14e5BbbDf";
    constructorArgs = [ROOT_CHAIN_MANAGER, ERC20_PREDICATE];
  } else {
    contractName = "ArbitrageExecutor";
    const poolAddress = process.env.AAVE_POOL_ADDRESS || "0x0000000000000000000000000000000000000000";
    constructorArgs = [poolAddress];
  }

  console.log(`📝 Deploying ${contractName}...`);
  console.log(`📋 Constructor args:`, constructorArgs);

  const Contract = await ethers.getContractFactory(contractName);
  const contract = await Contract.deploy(...constructorArgs);
  
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  console.log(`✅ ${contractName} deployed to: ${contractAddress}`);

  if (process.env.VERIFY === "true" && (networkName === "ethereumMainnet" || networkName === "polygonMainnet")) {
    console.log("⏳ Waiting 5 blocks for verification...");
    await contract.deploymentTransaction().wait(5);

    try {
      console.log("🔍 Verifying contract...");
      await run("verify:verify", {
        address: contractAddress,
        constructorArguments: constructorArgs,
      });
      console.log("✅ Contract verified!");
    } catch (error) {
      if (error.message.includes("already verified")) {
        console.log("✅ Contract already verified!");
      } else {
        console.error("❌ Verification failed:", error.message);
      }
    }
  }

  console.log("\n📊 Deployment Summary:");
  console.log(`Network: ${networkName}`);
  console.log(`Contract: ${contractName}`);
  console.log(`Address: ${contractAddress}`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Gas used: ${(await contract.deploymentTransaction().wait()).gasUsed.toString()}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
