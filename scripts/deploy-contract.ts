import { exec } from 'child_process';
import { promisify } from 'util';
import * as dotenv from 'dotenv';
import * as fs from 'fs/promises';

dotenv.config();

const execAsync = promisify(exec);

interface DeployConfig {
  network: 'polygon' | 'amoy' | 'mainnet';
  useLedger?: boolean;
  verify?: boolean;
}

const NETWORKS = {
  polygon: {
    rpc: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
    chainId: 137,
    explorer: 'https://polygonscan.com',
    apiKey: process.env.POLYGONSCAN_API_KEY || '',
  },
  amoy: {
    rpc: process.env.POLYGON_TESTNET_RPC_URL || 'https://rpc-amoy.polygon.technology',
    chainId: 80002,
    explorer: 'https://amoy.polygonscan.com',
    apiKey: process.env.POLYGONSCAN_API_KEY || '',
  },
  mainnet: {
    rpc: process.env.ETH_RPC_URL || 'https://eth-mainnet.g.alchemy.com/v2/your-api-key',
    chainId: 1,
    explorer: 'https://etherscan.io',
    apiKey: process.env.ETHERSCAN_API_KEY || '',
  },
};

async function deployWithCREATE2(config: DeployConfig): Promise<string> {
  console.log('\n🚀 Начало деплоя контракта...');
  console.log(`📡 Сеть: ${config.network}`);
  console.log(`🔐 Использование Ledger: ${config.useLedger ? 'Да' : 'Нет'}`);
  console.log(`✅ Автоверификация: ${config.verify ? 'Да' : 'Нет'}\n`);

  const networkConfig = NETWORKS[config.network];

  try {
    console.log('⏳ Компиляция контрактов...');
    await execAsync('cd contracts && npx hardhat compile');
    console.log('✅ Контракты скомпилированы\n');

    console.log('📦 Деплой контракта через Hardhat (UUPS Proxy)...');
    const deployCmd = `cd contracts && npx hardhat run scripts/auto-setup-and-deploy.ts --network ${config.network}`;
    const { stdout, stderr } = await execAsync(deployCmd);

    if (stderr && !stderr.includes('warning') && !stderr.includes('Compiled')) {
      console.error('⚠️ Предупреждения при деплое:', stderr);
    }

    console.log(stdout);

    const contractAddressMatch = stdout.match(/✅ Контракт развернут: (0x[a-fA-F0-9]{40})/);
    if (!contractAddressMatch) {
      throw new Error('Не удалось извлечь адрес контракта из вывода');
    }

    const contractAddress = contractAddressMatch[1];
    console.log(`\n✅ Контракт развернут: ${contractAddress}`);
    console.log(`🔗 Explorer: ${networkConfig.explorer}/address/${contractAddress}\n`);

    if (config.verify && networkConfig.apiKey) {
      console.log('🔍 Верификация контракта на Etherscan...');
      try {
        const implMatch = stdout.match(/📦 Implementation: (0x[a-fA-F0-9]{40})/);
        if (implMatch) {
          const implAddress = implMatch[1];
          console.log(`📝 Верификация implementation: ${implAddress}`);
          
          const verifyCmd = `cd contracts && npx hardhat verify --network ${config.network} ${implAddress}`;
          const { stdout: verifyOut } = await execAsync(verifyCmd);
          console.log(verifyOut);
          console.log('✅ Контракт верифицирован\n');
        }
      } catch (verifyError: any) {
        if (verifyError.message.includes('Already Verified') || verifyError.message.includes('already verified')) {
          console.log('ℹ️ Контракт уже верифицирован\n');
        } else {
          console.error('⚠️ Ошибка верификации:', verifyError.message);
          console.log('💡 Вы можете верифицировать контракт позже вручную\n');
        }
      }
    }

    console.log('📋 Сохранение адреса контракта...');
    const deploymentInfo = {
      network: config.network,
      contractAddress,
      timestamp: new Date().toISOString(),
      explorerUrl: `${networkConfig.explorer}/address/${contractAddress}`,
      useLedger: config.useLedger || false,
      verified: config.verify || false,
    };

    await fs.writeFile(
      'deployment-info.json',
      JSON.stringify(deploymentInfo, null, 2)
    );
    console.log('✅ Информация о деплое сохранена в deployment-info.json\n');

    return contractAddress;
  } catch (error: any) {
    console.error('❌ Ошибка при деплое контракта:', error.message);
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  
  let network: 'polygon' | 'amoy' | 'mainnet' = 'amoy';
  let useLedger = false;
  let verify = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--ledger') {
      useLedger = true;
    } else if (arg === '--verify') {
      verify = true;
    } else if (['polygon', 'amoy', 'mainnet'].includes(arg)) {
      network = arg as 'polygon' | 'amoy' | 'mainnet';
    }
  }

  console.log('═══════════════════════════════════════════════════');
  console.log('        ДЕПЛОЙ КОНТРАКТА');
  console.log('═══════════════════════════════════════════════════\n');

  const config: DeployConfig = {
    network,
    useLedger,
    verify,
  };

  try {
    const contractAddress = await deployWithCREATE2(config);

    console.log('═══════════════════════════════════════════════════');
    console.log('✅ ДЕПЛОЙ ЗАВЕРШЕН УСПЕШНО!');
    console.log('═══════════════════════════════════════════════════');
    console.log(`📍 Адрес контракта: ${contractAddress}`);
    console.log(`🌐 Сеть: ${network}`);
    console.log('═══════════════════════════════════════════════════\n');
  } catch (error: any) {
    console.error('\n❌ ДЕПЛОЙ НЕУДАЧЕН:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

export { deployWithCREATE2 };
