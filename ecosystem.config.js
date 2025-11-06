module.exports = {
  apps: [
    {
      name: 'trading-executor',
      script: 'server/src/trading/executeLive.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx',
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 5,
      min_uptime: '30s',
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        ETH_RPC_URL: process.env.ETH_RPC_URL,
        EXECUTOR_CONTRACT_ADDRESS: process.env.EXECUTOR_CONTRACT_ADDRESS,
        REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
        LEDGER_DERIVATION_PATH: process.env.LEDGER_DERIVATION_PATH || "m/44'/60'/0'/0/0"
      },
      error_file: './logs/trading-executor-error.log',
      out_file: './logs/trading-executor-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      kill_timeout: 5000,
    },
    {
      name: 'web-server',
      script: 'server/index.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx',
      instances: 2,
      exec_mode: 'cluster',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: '10s',
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      },
      error_file: './logs/web-server-error.log',
      out_file: './logs/web-server-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
    }
  ]
};
