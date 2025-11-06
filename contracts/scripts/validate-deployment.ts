
import { ethers } from "hardhat";

async function validateDeployment(contractAddress: string) {
  console.log("🔍 Validating contract deployment...");
  console.log("Contract address:", contractAddress);

  // 1. Check address format
  if (!ethers.isAddress(contractAddress)) {
    throw new Error("❌ Invalid contract address format");
  }

  // 2. Check contract code exists
  const code = await ethers.provider.getCode(contractAddress);
  if (code === "0x") {
    throw new Error("❌ No contract code found at address");
  }
  console.log("✅ Contract code found (", code.length / 2, "bytes)");

  // 3. Check contract is ArbitrageExecutor
  try {
    const contract = await ethers.getContractAt("ArbitrageExecutor", contractAddress);
    
    // Check owner
    const owner = await contract.owner();
    console.log("✅ Contract owner:", owner);

    // Check if contract is initialized
    const paused = await contract.paused();
    console.log("✅ Contract paused status:", paused);

    // Check version (if available)
    try {
      const version = await contract.version();
      console.log("✅ Contract version:", version);
    } catch (e) {
      console.log("ℹ️ Contract version not available");
    }

    return {
      valid: true,
      address: contractAddress,
      owner,
      codeSize: code.length / 2,
      paused
    };
  } catch (error: any) {
    throw new Error(`❌ Contract validation failed: ${error.message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    console.error("Usage: npx hardhat run scripts/validate-deployment.ts --network <network> -- <contract-address>");
    process.exit(1);
  }

  const contractAddress = args[0];
  
  try {
    const result = await validateDeployment(contractAddress);
    console.log("\n✅ Validation successful!");
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (error: any) {
    console.error("\n❌ Validation failed:");
    console.error(error.message);
    process.exit(1);
  }
}

main();
