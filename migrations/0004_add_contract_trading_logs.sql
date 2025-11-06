
CREATE TABLE IF NOT EXISTS contract_trading_logs (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timestamp TIMESTAMP DEFAULT NOW(),
  amount TEXT NOT NULL,
  route TEXT NOT NULL,
  pnl TEXT NOT NULL,
  gas_used TEXT NOT NULL,
  tx_hash TEXT,
  status VARCHAR(50) NOT NULL DEFAULT 'pending',
  error_message TEXT,
  metadata JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_logs_user_id ON contract_trading_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_contract_logs_timestamp ON contract_trading_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_contract_logs_status ON contract_trading_logs(status);
