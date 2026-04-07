/**
 * exportAbi.js — standalone ABI export script
 * Run: node scripts/exportAbi.js
 *
 * Reads the compiled artifact and writes frontend-handoff/SmartEscrow.json
 * You must run `npm run compile` before this.
 */

const fs = require("fs");
const path = require("path");

const NETWORK = process.env.NETWORK || "baseSepolia";
const ARTIFACT_PATH = path.join(
  __dirname,
  "../artifacts/contracts/SmartEscrow.sol/SmartEscrow.json"
);
const DEPLOYMENT_PATH = path.join(__dirname, `../deployments/${NETWORK}.json`);
const OUT_DIR = path.join(__dirname, "../frontend-handoff");
const OUT_FILE = path.join(OUT_DIR, "SmartEscrow.json");

function main() {
  // 1 — Check artifact exists
  if (!fs.existsSync(ARTIFACT_PATH)) {
    console.error("❌  Artifact not found. Run: npm run compile");
    process.exit(1);
  }

  // 2 — Read ABI from artifact
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT_PATH, "utf8"));

  // 3 — Check deployment info
  let contractAddress = "NOT_DEPLOYED_YET";
  let chainId = null;
  if (fs.existsSync(DEPLOYMENT_PATH)) {
    const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
    contractAddress = deployment.contractAddress;
    chainId = deployment.chainId;
  } else {
    console.warn(`⚠️  No deployment record found for network: ${NETWORK}`);
    console.warn("   Deploy first with: npm run deploy:baseSepolia");
  }

  // 4 — Write handoff file
  const handoff = {
    contractName: "SmartEscrow",
    network: NETWORK,
    chainId: chainId || 84532,
    contractAddress,
    rpcUrl:
      NETWORK === "baseSepolia"
        ? "https://sepolia.base.org"
        : "http://127.0.0.1:8545",
    abi: artifact.abi,
    exportedAt: new Date().toISOString(),
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(handoff, null, 2));

  console.log("✅  ABI exported!");
  console.log(`   File    : frontend-handoff/SmartEscrow.json`);
  console.log(`   Address : ${contractAddress}`);
  console.log(`   Network : ${NETWORK} (chainId: ${handoff.chainId})`);
  console.log(`   ABI     : ${artifact.abi.length} entries`);
}

main();
