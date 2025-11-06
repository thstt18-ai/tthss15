// Бесплатные RPC endpoints для разных сетей
export const RPC_ENDPOINTS = {
  // Polygon Mainnet (Chain ID: 137)
  polygon: [
    'https://polygon-rpc.com',
    'https://rpc-mainnet.matic.network',
    'https://polygon-bor-rpc.publicnode.com',
    'https://rpc-mainnet.maticvigil.com',
    'https://polygon.llamarpc.com',
    'https://polygon-pokt.nodies.app',
    'https://polygon.drpc.org',
    'https://1rpc.io/matic'
  ],
  // Polygon Amoy Testnet (Chain ID: 80002)
  amoy: [
    'https://rpc-amoy.polygon.technology',
    'https://polygon-amoy-bor-rpc.publicnode.com',
    'https://polygon-amoy.drpc.org'
  ],
  // BSC Mainnet (Chain ID: 56)
  bsc: [
    'https://bsc-dataseed.binance.org',
    'https://bsc-dataseed1.defibit.io',
    'https://bsc-dataseed1.ninicoin.io',
    'https://bsc.publicnode.com',
    'https://bsc.drpc.org',
    'https://1rpc.io/bnb'
  ],
  // Arbitrum One (Chain ID: 42161)
  arbitrum: [
    'https://arb1.arbitrum.io/rpc',
    'https://arbitrum-one.publicnode.com',
    'https://arbitrum.llamarpc.com',
    'https://arbitrum.drpc.org',
    'https://1rpc.io/arb'
  ],
  // Avalanche C-Chain (Chain ID: 43114)
  avalanche: [
    'https://api.avax.network/ext/bc/C/rpc',
    'https://avalanche-c-chain-rpc.publicnode.com',
    'https://avalanche.drpc.org',
    'https://1rpc.io/avax/c'
  ]
};

export function getRpcUrl(chainId: number, preferredUrl?: string): string {
  if (preferredUrl) {
    return preferredUrl;
  }

  let endpoints: string[] = [];
  
  switch (chainId) {
    case 137:
      endpoints = RPC_ENDPOINTS.polygon;
      break;
    case 80002:
      endpoints = RPC_ENDPOINTS.amoy;
      break;
    case 56:
      endpoints = RPC_ENDPOINTS.bsc;
      break;
    case 42161:
      endpoints = RPC_ENDPOINTS.arbitrum;
      break;
    case 43114:
      endpoints = RPC_ENDPOINTS.avalanche;
      break;
    default:
      endpoints = RPC_ENDPOINTS.polygon;
  }
  
  // Return first endpoint by default
  return endpoints[0];
}

export function getRpcFallbacks(chainId: number): string[] {
  switch (chainId) {
    case 137:
      return RPC_ENDPOINTS.polygon;
    case 80002:
      return RPC_ENDPOINTS.amoy;
    case 56:
      return RPC_ENDPOINTS.bsc;
    case 42161:
      return RPC_ENDPOINTS.arbitrum;
    case 43114:
      return RPC_ENDPOINTS.avalanche;
    default:
      return RPC_ENDPOINTS.polygon;
  }
}
