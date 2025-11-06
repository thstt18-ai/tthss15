import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "@nomicfoundation/hardhat-ethers";
import "@openzeppelin/hardhat-upgrades";
import "@typechain/hardhat";
import "hardhat-contract-sizer";
import * as dotenv from "dotenv";

// Загружаем переменные окружения из корневой директории и текущей
dotenv.config({ path: "../.env" });
dotenv.config();

// Множественные RPC эндпоинты для надежности
const POLYGON_RPC_ENDPOINTS = [
  process.env.POLYGON_RPC_URL,
  process.env.POLYGON_RPC,
  'https://polygon-rpc.com',
  'https://rpc-mainnet.matic.network',
  'https://polygon.llamarpc.com'
].filter(Boolean);

const POLYGON_RPC = POLYGON_RPC_ENDPOINTS[0] || 'https://polygon-rpc.com';
const AMOY_RPC = process.env.POLYGON_TESTNET_RPC_URL || process.env.AMOY_RPC || 'https://rpc-amoy.polygon.technology';
const ETH_RPC = process.env.ETH_RPC_URL || 'https://eth-mainnet.g.alchemy.com/v2/your-api-key';
const PRIVATE_KEY = process.env.PRIVATE_KEY || '';

// Валидация PRIVATE_KEY
if (!PRIVATE_KEY) {
  console.warn('⚠️  WARNING: PRIVATE_KEY не установлен в .env файле!');
}

const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || '';

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      viaIR: true,
    },
  },
  ignoreFiles: [
    "**/node_modules/@aave/core-v3/contracts/dependencies/**",
  ],
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts"
  },
  external: {
    contracts: [
      {
        artifacts: "node_modules/@aave/core-v3/artifacts",
      },
    ],
  },
  networks: {
    hardhat: {
      chainId: 31337,
      forking: process.env.FORK_MAINNET === "true" ? {
        url: process.env.MAINNET_RPC_URL || `https://mainnet.infura.io/v3/${process.env.INFURA_PROJECT_ID}`,
        blockNumber: process.env.FORK_BLOCK_NUMBER ? parseInt(process.env.FORK_BLOCK_NUMBER) : undefined
      } : undefined
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337
    },
    mainnet: {
      url: ETH_RPC,
      chainId: 1,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
      gasPrice: "auto",
      timeoutBlocks: 200,
      timeout: 120000,
    },
    polygon: {
      url: process.env.POLYGON_RPC || process.env.POLYGON_RPC_URL || process.env.MAINNET_RPC_URL || POLYGON_RPC,
      chainId: 137,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
      gas: "auto",
      gasPrice: undefined, // Позволяем EIP-1559
      timeoutBlocks: 500,
      timeout: 600000, // 10 минут
      confirmations: 2,
    },
    amoy: {
      url: AMOY_RPC,
      chainId: 80002,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
      gasPrice: "auto",
      timeoutBlocks: 200,
      timeout: 60000,
    },
  },
  etherscan: {
    apiKey: {
      mainnet: ETHERSCAN_API_KEY,
      polygon: process.env.POLYGONSCAN_API_KEY || "",
      polygonAmoy: process.env.POLYGONSCAN_API_KEY || "",
    },
  },
  contractSizer: {
    alphaSort: true,
    runOnCompile: true,
    disambiguatePaths: false,
  },
  sourcify: {
    enabled: true
  }
};

export default config;