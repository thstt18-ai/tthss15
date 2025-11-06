
import * as fs from 'fs';
import * as path from 'path';

export function saveDeployment(network: string, contractName: string, proxyAddress: string, implementationAddress?: string) {
  const deploymentsDir = path.join(__dirname, '..', 'deployments', network);
  
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir, { recursive: true });
  }
  
  const deploymentData = {
    address: proxyAddress,
    implementation: implementationAddress,
    network,
    timestamp: new Date().toISOString()
  };
  
  const filePath = path.join(deploymentsDir, `${contractName}-proxy.json`);
  fs.writeFileSync(filePath, JSON.stringify(deploymentData, null, 2));
  
  console.log(`✅ Deployment saved to ${filePath}`);
}
