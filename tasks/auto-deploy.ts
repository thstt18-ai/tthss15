import { task } from 'hardhat/config';
import { ethers } from 'hardhat';

/**
 * CREATE2 Deterministic Deployment Task
 * 
 * Deploys contracts using CREATE2 for predictable addresses
 * Automatically verifies on Etherscan after deployment
 */
task('auto-deploy', 'Deploy contracts using CREATE2 factory')
  .addOptionalParam('salt', 'Salt for CREATE2 deployment', 'tthss1-v1.0.0')
  .addOptionalParam('verify', 'Auto-verify on Etherscan', 'true')
  .setAction(async (taskArgs, hre) => {
    console.log('\n🚀 Starting CREATE2 Deterministic Deployment...\n');

    const { salt, verify } = taskArgs;
    const network = hre.network.name;

    // CREATE2 Factory Address (Universal across all networks)
    const CREATE2_FACTORY = '0x4e59b44847b379578588920cA78FbF26c0B4956C';

    console.log(`Network: ${network}`);
    console.log(`CREATE2 Factory: ${CREATE2_FACTORY}`);
    console.log(`Salt: ${salt}\n`);

    // Hash salt for CREATE2
    const saltBytes32 = ethers.keccak256(ethers.toUtf8Bytes(salt));
    console.log(`Salt Hash: ${saltBytes32}\n`);

    // Get deployer wallet
    const [deployer] = await hre.ethers.getSigners();
    console.log(`Deployer: ${deployer.address}`);
    console.log(`Balance: ${ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address))} ETH\n`);

    // ========================================
    // 1. Deploy ArbitrageExecutor
    // ========================================
    console.log('📝 Compiling ArbitrageExecutor...');
    const ArbitrageExecutor = await hre.ethers.getContractFactory('ArbitrageExecutor');
    
    // Get initialization bytecode
    const arbitrageInitCode = ArbitrageExecutor.bytecode;
    
    // Compute CREATE2 address
    const arbitrageAddress = ethers.getCreate2Address(
      CREATE2_FACTORY,
      saltBytes32,
      ethers.keccak256(arbitrageInitCode)
    );
    
    console.log(`\n✨ Predicted ArbitrageExecutor Address: ${arbitrageAddress}`);
    console.log(`\n⚠️  IMPORTANT: Send 0.05 ETH to ${arbitrageAddress} for gas before deployment!\n`);
    
    // Wait for user confirmation
    await new Promise(resolve => {
      console.log('Press Ctrl+C to cancel, or the deployment will continue in 10 seconds...');
      setTimeout(resolve, 10000);
    });

    console.log('\n📤 Deploying ArbitrageExecutor via CREATE2...');
    
    // Deploy via CREATE2
    const deployTx = await deployer.sendTransaction({
      to: CREATE2_FACTORY,
      data: saltBytes32 + arbitrageInitCode.slice(2),
      gasLimit: 5000000
    });
    
    console.log(`Transaction hash: ${deployTx.hash}`);
    const receipt = await deployTx.wait();
    console.log(`✅ Deployed in block ${receipt?.blockNumber}`);

    // ========================================
    // 2. Deploy FlashbotVault
    // ========================================
    console.log('\n📝 Deploying FlashbotVault...');
    const FlashbotVault = await hre.ethers.getContractFactory('FlashbotVault');
    const flashbotVaultInitCode = FlashbotVault.bytecode;
    
    const flashbotVaultAddress = ethers.getCreate2Address(
      CREATE2_FACTORY,
      saltBytes32,
      ethers.keccak256(flashbotVaultInitCode)
    );
    
    console.log(`✨ Predicted FlashbotVault Address: ${flashbotVaultAddress}`);
    
    const deployFlashbotTx = await deployer.sendTransaction({
      to: CREATE2_FACTORY,
      data: saltBytes32 + flashbotVaultInitCode.slice(2),
      gasLimit: 3000000
    });
    
    console.log(`Transaction hash: ${deployFlashbotTx.hash}`);
    await deployFlashbotTx.wait();
    console.log(`✅ FlashbotVault deployed`);

    // ========================================
    // 3. Deploy MetaTxRouter
    // ========================================
    console.log('\n📝 Deploying MetaTxRouter...');
    const MetaTxRouter = await hre.ethers.getContractFactory('MetaTxRouter');
    const metaTxRouterInitCode = MetaTxRouter.bytecode;
    
    const metaTxRouterAddress = ethers.getCreate2Address(
      CREATE2_FACTORY,
      saltBytes32,
      ethers.keccak256(metaTxRouterInitCode)
    );
    
    console.log(`✨ Predicted MetaTxRouter Address: ${metaTxRouterAddress}`);
    
    const deployMetaTxTx = await deployer.sendTransaction({
      to: CREATE2_FACTORY,
      data: saltBytes32 + metaTxRouterInitCode.slice(2),
      gasLimit: 2000000
    });
    
    console.log(`Transaction hash: ${deployMetaTxTx.hash}`);
    await deployMetaTxTx.wait();
    console.log(`✅ MetaTxRouter deployed`);

    // ========================================
    // 4. Verify on Etherscan
    // ========================================
    if (verify === 'true' && network !== 'hardhat' && network !== 'localhost') {
      console.log('\n📋 Verifying contracts on Etherscan...');
      
      try {
        await hre.run('verify:verify', {
          address: arbitrageAddress,
          constructorArguments: [],
        });
        console.log(`✅ ArbitrageExecutor verified`);
      } catch (error: any) {
        console.log(`⚠️  Verification failed: ${error.message}`);
      }

      try {
        await hre.run('verify:verify', {
          address: flashbotVaultAddress,
          constructorArguments: [],
        });
        console.log(`✅ FlashbotVault verified`);
      } catch (error: any) {
        console.log(`⚠️  Verification failed: ${error.message}`);
      }

      try {
        await hre.run('verify:verify', {
          address: metaTxRouterAddress,
          constructorArguments: [],
        });
        console.log(`✅ MetaTxRouter verified`);
      } catch (error: any) {
        console.log(`⚠️  Verification failed: ${error.message}`);
      }
    }

    // ========================================
    // 5. Transfer ownership to Gnosis Safe (3-of-5)
    // ========================================
    const GNOSIS_SAFE = process.env.GNOSIS_SAFE_ADDRESS || '0x0000000000000000000000000000000000000000';
    
    if (GNOSIS_SAFE !== '0x0000000000000000000000000000000000000000') {
      console.log(`\n🔐 Transferring ownership to Gnosis Safe: ${GNOSIS_SAFE}`);
      
      const arbitrageContract = await hre.ethers.getContractAt('ArbitrageExecutor', arbitrageAddress);
      const transferTx = await arbitrageContract.transferOwnership(GNOSIS_SAFE);
      await transferTx.wait();
      
      console.log(`✅ Ownership transferred`);
    } else {
      console.log(`\n⚠️  GNOSIS_SAFE_ADDRESS not set in .env - skipping ownership transfer`);
    }

    // ========================================
    // Summary
    // ========================================
    console.log('\n' + '='.repeat(60));
    console.log('✅ DEPLOYMENT COMPLETE');
    console.log('='.repeat(60));
    console.log(`Network: ${network}`);
    console.log(`ArbitrageExecutor: ${arbitrageAddress}`);
    console.log(`FlashbotVault: ${flashbotVaultAddress}`);
    console.log(`MetaTxRouter: ${metaTxRouterAddress}`);
    console.log('='.repeat(60));
  });

export default {};
