# EscrowPay 🔒

> A trustless, UPI-style escrow payment system deployed on **Base Sepolia** testnet.
> Money gets locked on-chain and released only when the buyer confirms delivery — no bank, no middleman.

[![Solidity](https://img.shields.io/badge/Solidity-0.8.0-363636?logo=solidity)](https://soliditylang.org)
[![Network](https://img.shields.io/badge/Network-Base%20Sepolia-0052FF)](https://sepolia.basescan.org)
[![Tests](https://img.shields.io/badge/Tests-18%20passing-brightgreen)](./test/SmartEscrow.test.js)
[![License](https://img.shields.io/badge/License-MIT-blue)](./LICENSE)

---

## What is EscrowPay?

EscrowPay is a smart contract that acts as a digital safety deposit box for payments. When a buyer sends ETH:

1. The funds are **locked** in the contract — nobody can touch them
2. The seller **delivers** the goods or service
3. The buyer **confirms delivery** → seller gets paid automatically
4. If something goes wrong, the buyer **raises a dispute** → an admin steps in to resolve it

No trust required. The code enforces the rules.

---

## How It Works

```
Buyer sends ETH          Buyer confirms            Seller receives ETH
      │                       │                           │
      ▼                       ▼                           ▼
 [AWAITING] ──────────► [COMPLETE] ──────────────────────►
      │
      │  Buyer raises dispute
      ▼
 [DISPUTED] ──── Admin resolves ────► [RESOLVED]
                                      ├── Refund to buyer
                                      └── Release to seller
```

---

## Project Structure

```
upipro/
├── contracts/
│   └── SmartEscrow.sol            ← The escrow contract
├── scripts/
│   ├── deploy.js                  ← Deployment script
│   └── exportAbi.js               ← Standalone ABI export utility
├── test/
│   └── SmartEscrow.test.js        ← Full test suite (Hardhat + Chai)
├── deployments/
│   └── baseSepolia.json           ← Auto-generated after deploy
├── frontend-handoff/
│   └── SmartEscrow.json           ← Contract address + ABI for the frontend
├── hardhat.config.js
├── package.json
├── .env.example                   ← Copy to .env and fill in
└── .gitignore
```

---

## Quick Start

### Prerequisites
- Node.js v16+
- A wallet with Base Sepolia ETH ([get some free here](#get-testnet-eth))

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in:

```env
PRIVATE_KEY=your_wallet_private_key_without_0x
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org
BASESCAN_API_KEY=optional_for_contract_verification
```

> ⚠️ **Never commit your `.env` file.** It contains your private key. It's already in `.gitignore` — don't override that.

### 3. Get testnet ETH

You need Base Sepolia ETH to deploy. It's free:

- [Coinbase Faucet](https://www.coinbase.com/faucets/base-ethereum-goerli-faucet)
- [Alchemy Faucet](https://www.alchemy.com/faucets/base-sepolia)

### 4. Run tests (no wallet needed)

```bash
npm test
```

Runs all 18 test cases against a local Hardhat in-memory network. No real ETH used.

### 5. Deploy to Base Sepolia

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

### 6. Verify on Basescan (optional)

Makes your contract source code publicly readable — great for transparency and hackathon judges.

```bash
npx hardhat verify --network baseSepolia <CONTRACT_ADDRESS>
```

---

## Test Coverage

| Suite | What's tested |
|---|---|
| Deployment | Admin address set correctly, `escrowCount` starts at 0 |
| `createEscrow()` | Creates escrow, stores data, holds ETH, emits event, reverts on 0 ETH |
| `confirmDelivery()` | Pays seller, sets state to COMPLETE, emits event, reverts if not buyer or wrong state |
| `raiseDispute()` | Sets state to DISPUTED, emits event, reverts if not buyer or wrong state |
| `resolveDispute()` | Pays buyer or seller, sets RESOLVED, emits event, reverts if not admin or not disputed |
| Multiple escrows | Independent tracking — resolving one doesn't affect others |

---

## Smart Contract Reference

**Network:** Base Sepolia (chainId: `84532`)
**Solidity:** `^0.8.0`

### Escrow States

| Value | State | Meaning |
|---|---|---|
| `0` | `AWAITING_DELIVERY` | Funds locked, waiting for buyer action |
| `1` | `COMPLETE` | Buyer confirmed, seller has been paid |
| `2` | `DISPUTED` | Buyer flagged an issue, awaiting admin |
| `3` | `RESOLVED` | Admin settled the dispute |

### Functions

| Function | Who can call | Description |
|---|---|---|
| `createEscrow(seller, description)` | Buyer (payable) | Locks ETH in a new escrow |
| `confirmDelivery(escrowId)` | Buyer | Releases ETH to the seller |
| `raiseDispute(escrowId)` | Buyer | Flags the escrow as disputed |
| `resolveDispute(escrowId, releaseToBuyer)` | Admin only | Settles a dispute — pass `true` to refund buyer, `false` to pay seller |
| `getEscrow(escrowId)` | Anyone | Reads escrow details (buyer, seller, amount, state, description) |

### Events

| Event | Emitted when |
|---|---|
| `EscrowCreated(id, buyer, seller, amount, description)` | A new escrow is created |
| `DeliveryConfirmed(id)` | Buyer confirms delivery |
| `DisputeRaised(id)` | Buyer raises a dispute |
| `DisputeResolved(id, releasedToBuyer)` | Admin resolves a dispute |

---

## Frontend Integration

After deployment, `frontend-handoff/SmartEscrow.json` contains everything the frontend needs:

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

### Usage with ethers.js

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

// Confirm delivery → pays the seller
await contract.confirmDelivery(escrowId);

// Raise a dispute
await contract.raiseDispute(escrowId);

// Resolve dispute (admin only)
// true = refund buyer | false = pay seller
await contract.resolveDispute(escrowId, true);

// Read escrow details
const [buyer, seller, amount, state, description] = await contract.getEscrow(escrowId);
// state: 0=AWAITING | 1=COMPLETE | 2=DISPUTED | 3=RESOLVED
```

---

## Roles

| Role | Who | Permissions |
|---|---|---|
| **Buyer** | Wallet that created the escrow | `createEscrow`, `confirmDelivery`, `raiseDispute` |
| **Seller** | Wallet specified at creation | Receives funds on delivery confirmation |
| **Admin** | Wallet that deployed the contract | `resolveDispute` only |

---

## Links

- [Base Sepolia Explorer](https://sepolia.basescan.org)
- [Coinbase Faucet](https://www.coinbase.com/faucets/base-ethereum-goerli-faucet)
- [Alchemy Faucet](https://www.alchemy.com/faucets/base-sepolia)
- [Hardhat Docs](https://hardhat.org/docs)
- [ethers.js Docs](https://docs.ethers.org)

---

*Built for a hackathon. Deployed on testnet — do not use with real funds.*