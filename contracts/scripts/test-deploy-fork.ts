import { ethers } from "hardhat";

async function main() {
  console.log("🧪 Testing deployment on local fork...");

  const [deployer] = await ethers.getSigners();
  console.log("Test deployer:", deployer.address);

  // Get network info
  const network = await ethers.provider.getNetwork();
  console.log("Network:", network.name, "Chain ID:", network.chainId);

  // Check balance
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Deployer balance:", ethers.formatEther(balance), "ETH");

  // Deploy ArbitrageExecutor
  console.log("\n📦 Deploying ArbitrageExecutor...");
  const ArbitrageExecutor = await ethers.getContractFactory("ArbitrageExecutor");

  // Estimate deployment gas
  const deployTx = await ArbitrageExecutor.getDeployTransaction();
  const gasEstimate = await ethers.provider.estimateGas(deployTx);
  console.log("Estimated gas:", gasEstimate.toString());

  const contract = await ArbitrageExecutor.deploy();
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log("✅ Contract deployed to:", contractAddress);

  // Verify deployment
  const code = await ethers.provider.getCode(contractAddress);
  console.log("Contract code size:", code.length / 2, "bytes");

  // Test contract interaction
  const deployedContract = await ethers.getContractAt("ArbitrageExecutor", contractAddress);
  const owner = await deployedContract.owner();
  console.log("Contract owner:", owner);

  // Verify owner is deployer
  if (owner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("❌ Owner mismatch!");
  }

  console.log("\n✅ All deployment tests passed!");
  console.log("Contract address:", contractAddress);

  return {
    contractAddress,
    owner,
    codeSize: code.length / 2,
    gasUsed: gasEstimate.toString()
  };
}

main()
  .then((result) => {
    console.log("\n📊 Deployment Summary:");
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  })
  .catch((error) => {
    console.error("\n❌ Deployment test failed:");
    console.error(error);
    process.exit(1);
  });