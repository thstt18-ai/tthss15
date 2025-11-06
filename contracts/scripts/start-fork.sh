
#!/bin/bash

echo "🍴 Starting local Ethereum mainnet fork..."

# Загрузка переменных окружения
if [ -f "../.env" ]; then
  source ../.env
elif [ -f ".env" ]; then
  source .env
fi

# Check if INFURA_PROJECT_ID is set
if [ -z "$INFURA_PROJECT_ID" ]; then
  echo "❌ Error: INFURA_PROJECT_ID not set"
  echo "Please set INFURA_PROJECT_ID in .env file"
  echo "Example: INFURA_PROJECT_ID=your_infura_project_id"
  exit 1
fi

# Start Hardhat node with fork
echo "Starting Hardhat node on port 8545..."
echo "Fork URL: https://mainnet.infura.io/v3/$INFURA_PROJECT_ID"
npx hardhat node --fork https://mainnet.infura.io/v3/$INFURA_PROJECT_ID --port 8545

echo "✅ Local fork is running on http://localhost:8545"
echo "You can now run deployment scripts against this fork"
