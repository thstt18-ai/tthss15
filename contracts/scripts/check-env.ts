
import * as dotenv from "dotenv";
import * as path from "path";

// Загружаем все возможные .env файлы
dotenv.config({ path: path.join(__dirname, "..", "..", ".env") });
dotenv.config({ path: path.join(__dirname, "..", ".env") });

console.log("\n🔍 Environment Variables Check:\n");
console.log("=".repeat(60));

const vars = [
  "PRIVATE_KEY",
  "POLYGON_RPC",
  "POLYGON_RPC_URL",
  "AMOY_RPC",
  "POLYGON_TESTNET_RPC_URL"
];

vars.forEach(varName => {
  const value = process.env[varName];
  if (value) {
    const masked = varName === "PRIVATE_KEY" 
      ? `${value.substring(0, 6)}...${value.substring(value.length - 4)}` 
      : value.substring(0, 50);
    console.log(`✅ ${varName}: ${masked} (length: ${value.length})`);
  } else {
    console.log(`❌ ${varName}: NOT SET`);
  }
});

console.log("=".repeat(60) + "\n");

// Проверяем формат PRIVATE_KEY
if (process.env.PRIVATE_KEY) {
  const pk = process.env.PRIVATE_KEY;
  const isValid = pk.startsWith('0x') && pk.length === 66;
  const isValidWithout0x = !pk.startsWith('0x') && pk.length === 64;
  
  if (isValid) {
    console.log("✅ PRIVATE_KEY format is correct (0x + 64 hex chars)");
  } else if (isValidWithout0x) {
    console.log("⚠️  PRIVATE_KEY is valid but missing '0x' prefix");
    console.log("   Recommended: Add '0x' prefix in .env file");
  } else {
    console.log(`❌ PRIVATE_KEY format is INVALID (length: ${pk.length}, expected: 66 with 0x or 64 without)`);
  }
} else {
  console.log("❌ PRIVATE_KEY is NOT SET - deployment will fail!");
  console.log("\n💡 Solution:");
  console.log("   1. Create .env file in project root");
  console.log("   2. Add line: PRIVATE_KEY=0x<your_64_char_private_key>");
  console.log("   3. Make sure .env is NOT committed to git\n");
}
