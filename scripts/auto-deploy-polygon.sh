
#!/bin/bash

set -e

echo "🚀 Starting Polygon Mainnet Auto-Deploy..."

# Navigate to contracts directory
cd contracts

# Clean previous artifacts
echo "🧹 Cleaning previous artifacts..."
rm -rf deployments/polygon artifacts cache
npx hardhat clean

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  npm install --legacy-peer-deps
fi

# Compile contracts
echo "🔨 Compiling contracts..."
npx hardhat compile

# Deploy to Polygon
echo "🌐 Deploying to Polygon Mainnet..."
npx hardhat run scripts/deploy-aave-pool.ts --network polygon

# Check if deployment was successful
if [ -f "deployments/polygon/ArbitrageExecutor-proxy.json" ]; then
  echo "✅ DONE: Deployment successful!"
  cat deployments/polygon/ArbitrageExecutor-proxy.json
  
  # Git commit and push
  cd ..
  git add -A
  git commit -m "fix: auto-deploy Polygon with PRIVATE_KEY" || echo "No changes to commit"
  git push origin main || echo "Push failed or not configured"
  
  echo "✅ Auto-deploy completed successfully!"
else
  echo "❌ ERROR: Deployment artifact not found"
  exit 1
fi
