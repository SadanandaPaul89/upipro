const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const signers = await hre.ethers.getSigners();

  console.log("===========================================");
  console.log("  EscrowPay — SmartEscrow Deployer");
  console.log("===========================================");

  if (!signers || signers.length === 0) {
    console.error("\n❌  No wallet found! Make sure you:");
    console.error("    1. Created a .env file (copy from .env.example)");
    console.error("    2. Set PRIVATE_KEY=<your_key_without_0x_prefix>");
    console.error("    3. The key is a valid 64-character hex string");
    process.exit(1);
  }

  const deployer = signers[0];
  console.log(`Deploying from: ${deployer.address}`);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`Deployer balance: ${hre.ethers.formatEther(balance)} ETH`);

  if (balance === 0n) {
    console.error("\n❌  Deployer has 0 ETH. Fund the wallet from Base Sepolia faucet first.");
    console.error("    Faucet: https://www.coinbase.com/faucets/base-ethereum-goerli-faucet");
    process.exit(1);
  }

  console.log("\n🚀  Deploying SmartEscrow...");
  const SmartEscrow = await hre.ethers.getContractFactory("SmartEscrow");
  const contract = await SmartEscrow.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  const network = hre.network.name;

  console.log(`\n✅  SmartEscrow deployed!`);
  console.log(`    Contract address : ${address}`);
  console.log(`    Network          : ${network} (chainId: ${hre.network.config.chainId})`);
  console.log(`    Admin (deployer) : ${deployer.address}`);

  if (network === "baseSepolia") {
    console.log(`\n🔍  View on Basescan:`);
    console.log(`    https://sepolia.basescan.org/address/${address}`);
    console.log(`\n💡  To verify on Basescan run:`);
    console.log(`    npx hardhat verify --network baseSepolia ${address}`);
  }

  // Save deployment info
  const deploymentInfo = {
    network,
    chainId: hre.network.config.chainId,
    contractAddress: address,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
  };

  const outDir = path.join(__dirname, "../deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${network}.json`);
  fs.writeFileSync(outFile, JSON.stringify(deploymentInfo, null, 2));
  console.log(`\n📄  Deployment info saved to: deployments/${network}.json`);

  // Also export ABI immediately after deploy
  await exportAbi(address, network);
}

async function exportAbi(address, network) {
  const artifactPath = path.join(
    __dirname,
    "../artifacts/contracts/SmartEscrow.sol/SmartEscrow.json"
  );

  if (!fs.existsSync(artifactPath)) {
    console.warn("\n⚠️  ABI artifact not found. Run `npm run compile` first.");
    return;
  }

  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const handoff = {
    contractName: "SmartEscrow",
    network,
    chainId: hre.network.config.chainId,
    contractAddress: address,
    rpcUrl:
      network === "baseSepolia"
        ? "https://sepolia.base.org"
        : "http://127.0.0.1:8545",
    abi: artifact.abi,
    exportedAt: new Date().toISOString(),
  };

  const outDir = path.join(__dirname, "../frontend-handoff");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, "SmartEscrow.json");
  fs.writeFileSync(outFile, JSON.stringify(handoff, null, 2));
  console.log(`📦  Frontend handoff file written to: frontend-handoff/SmartEscrow.json`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
