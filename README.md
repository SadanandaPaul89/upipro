# EscrowPay — Smart Contract Backend

> **Hackathon project.** UPI-style escrow payment system deployed on **Base Sepolia** testnet.
> This repo contains the Solidity contract, deploy scripts, tests, and a frontend handoff file.

---

## 📁 Project Structure

```
upipro/
├── contracts/
│   └── SmartEscrow.sol        ← The escrow contract
├── scripts/
│   ├── deploy.js              ← Deployment script
│   └── exportAbi.js           ← Standalone ABI export utility
├── test/
│   └── SmartEscrow.test.js    ← Full test suite (Hardhat + Chai)
├── deployments/
│   └── baseSepolia.json       ← Auto-generated after deploy
├── frontend-handoff/
│   └── SmartEscrow.json       ← CONTRACT ADDRESS + ABI for the frontend team
├── hardhat.config.js
├── package.json
├── .env.example               ← Copy to .env and fill in
└── .gitignore
```

---

## ⚙️ Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
# Copy the template
cp .env.example .env
```

Edit `.env`:
```env
PRIVATE_KEY=<your_wallet_private_key_without_0x>
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org
BASESCAN_API_KEY=<optional_for_verification>
```

> ⚠️ **NEVER commit your `.env` file.** It's already in `.gitignore`.

### 3. Get testnet ETH
You need Base Sepolia ETH to deploy. Use either faucet:
- **Coinbase Faucet**: https://www.coinbase.com/faucets/base-ethereum-goerli-faucet
- **Alchemy Faucet**: https://www.alchemy.com/faucets/base-sepolia

---

## 🧪 Running Tests (Local — no wallet needed)

```bash
npm test
```

This runs against a local Hardhat in-memory network. All 18 test cases should pass.

**Test coverage:**
| Suite | Tests |
|---|---|
| Deployment | admin set, escrowCount = 0 |
| `createEscrow()` | creates, stores data, holds ETH, emits event, reverts on 0 ETH |
| `confirmDelivery()` | pays seller, sets COMPLETE, emits event, reverts if not buyer / wrong state |
| `raiseDispute()` | sets DISPUTED, emits event, reverts if not buyer / wrong state |
| `resolveDispute()` | pays buyer or seller, sets RESOLVED, emits event, reverts if not admin / not disputed |
| Multiple escrows | independent tracking, resolving one doesn't affect others |

---

## 🚀 Deploying to Base Sepolia

```bash
npm run deploy:baseSepolia
```

Expected output:
```
===========================================
  EscrowPay — SmartEscrow Deployer
===========================================
Deploying from: 0xYourWalletAddress
Deployer balance: 0.05 ETH

🚀  Deploying SmartEscrow...

✅  SmartEscrow deployed!
    Contract address : 0xABCD...
    Network          : baseSepolia (chainId: 84532)
    Admin (deployer) : 0xYourWalletAddress

🔍  View on Basescan:
    https://sepolia.basescan.org/address/0xABCD...

📄  Deployment info saved to: deployments/baseSepolia.json
📦  Frontend handoff file written to: frontend-handoff/SmartEscrow.json
```

---

## ✅ Verifying on Basescan (optional but recommended)

```bash
npx hardhat verify --network baseSepolia <CONTRACT_ADDRESS>
```

This makes the source code publicly readable on Basescan — great for hackathon judges.

---

## 📦 Frontend Handoff

After deployment, the file `frontend-handoff/SmartEscrow.json` contains everything
the frontend team needs:

```json
{
  "contractName": "SmartEscrow",
  "network": "baseSepolia",
  "chainId": 84532,
  "contractAddress": "0xABCD...",
  "rpcUrl": "https://sepolia.base.org",
  "abi": [ ... ],
  "exportedAt": "2026-04-07T..."
}
```

**Frontend usage with ethers.js:**
```js
import { ethers } from "ethers";
import handoff from "./frontend-handoff/SmartEscrow.json";

const provider = new ethers.BrowserProvider(window.ethereum);
const signer = await provider.getSigner();
const contract = new ethers.Contract(handoff.contractAddress, handoff.abi, signer);

// Create an escrow (buyer sends ETH)
const tx = await contract.createEscrow(sellerAddress, "Payment for item", {
  value: ethers.parseEther("0.01"),
});
await tx.wait();

// Confirm delivery (buyer)
await contract.confirmDelivery(escrowId);

// Raise dispute (buyer)
await contract.raiseDispute(escrowId);

// Resolve dispute (admin only)
await contract.resolveDispute(escrowId, true); // true = refund buyer

// Read escrow state
const [buyer, seller, amount, state, description] = await contract.getEscrow(escrowId);
// state: 0=AWAITING, 1=COMPLETE, 2=DISPUTED, 3=RESOLVED
```

---

## 📜 Contract: SmartEscrow

**Network:** Base Sepolia (chainId: 84532)  
**Solidity:** `^0.8.0`

### State Enum
| Value | Meaning |
|---|---|
| `0` | AWAITING_DELIVERY |
| `1` | COMPLETE |
| `2` | DISPUTED |
| `3` | RESOLVED |

### Functions
| Function | Who | Description |
|---|---|---|
| `createEscrow(seller, description)` | Buyer (payable) | Creates escrow, locks ETH |
| `confirmDelivery(escrowId)` | Buyer | Releases payment to seller |
| `raiseDispute(escrowId)` | Buyer | Flags escrow as disputed |
| `resolveDispute(escrowId, releaseToBuyer)` | Admin | Settles dispute |
| `getEscrow(escrowId)` | Anyone | Reads escrow details |

### Events
| Event | When |
|---|---|
| `EscrowCreated(id, buyer, seller, amount, description)` | On create |
| `DeliveryConfirmed(id)` | On confirm |
| `DisputeRaised(id)` | On dispute |
| `DisputeResolved(id, releasedToBuyer)` | On resolution |

---

## 🔗 Useful Links
- [Base Sepolia Explorer](https://sepolia.basescan.org)
- [Base Sepolia Faucet](https://www.coinbase.com/faucets/base-ethereum-goerli-faucet)
- [Hardhat Docs](https://hardhat.org/docs)
- [ethers.js Docs](https://docs.ethers.org)
