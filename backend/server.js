/**
 * EscrowPay — Relay Backend Server
 *
 * This Express API acts as a relay between the frontend (users with UPI IDs)
 * and the SmartEscrow V2 contract on Base Sepolia. The admin wallet signs
 * all transactions on behalf of users.
 */

require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const express = require("express");
const cors = require("cors");
const { ethers } = require("ethers");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');

// ─── Config ───
const PORT = process.env.PORT || 3001;
const RPC_URL = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
const PRIVATE_KEY = process.env.PRIVATE_KEY;

if (!PRIVATE_KEY) {
  console.error("❌  PRIVATE_KEY not set in .env");
  process.exit(1);
}

// ─── Load Contract ABI & Address ───
let CONTRACT_ADDRESS;
let CONTRACT_ABI;

// Try to load from frontend-handoff (auto-generated on deploy)
const handoffPath = path.resolve(__dirname, "../frontend-handoff/SmartEscrow.json");
if (fs.existsSync(handoffPath)) {
  const handoff = JSON.parse(fs.readFileSync(handoffPath, "utf8"));
  CONTRACT_ADDRESS = handoff.contractAddress;
  CONTRACT_ABI = handoff.abi;
  console.log(`📦  Loaded contract from handoff: ${CONTRACT_ADDRESS}`);
} else {
  console.error("❌  No frontend-handoff/SmartEscrow.json found. Deploy the contract first.");
  process.exit(1);
}

// ─── Ethers setup ───
const provider = new ethers.JsonRpcProvider(RPC_URL);
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, wallet);

console.log(`🔑  Relay wallet: ${wallet.address}`);

// ─── Express App ───
const app = express();
app.use(cors());
app.use(express.json());

// Serve frontend static files
app.use(express.static(path.resolve(__dirname, "../frontend")));

// ─── Health ───
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", relay: wallet.address, contract: CONTRACT_ADDRESS });
});

// ─── User Authentication & Subscription (SQLite) ───
let db;
async function initDB() {
  db = await open({
    filename: path.resolve(__dirname, 'database.sqlite'),
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      upi TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      isPro BOOLEAN DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      upi TEXT NOT NULL
    );
  `);
  console.log("💿 SQLite initialized");

  // Seed premium member
  const premium = await db.get("SELECT * FROM users WHERE upi = ?", ["premium@upi"]);
  if (!premium) {
    await db.run(
      "INSERT INTO users (upi, password, isPro) VALUES (?, ?, ?)",
      ["premium@upi", hashPassword("premium123"), 1]
    );
    console.log("✨ Seeded premium member: premium@upi / premium123");
  }
}
// Init DB async immediately
initDB().catch(console.error);

function hashPassword(password) { return crypto.createHash("sha256").update(password).digest("hex"); }

app.post("/api/auth/signup", async (req, res) => {
  try {
    const { upi, password } = req.body;
    if (!upi || !password) return res.status(400).json({ error: "Missing fields" });

    const existing = await db.get("SELECT * FROM users WHERE upi = ?", [upi]);
    if (existing) return res.status(400).json({ error: "UPI already registered" });

    await db.run("INSERT INTO users (upi, password, isPro) VALUES (?, ?, ?)", [upi, hashPassword(password), 0]);
    res.json({ success: true, message: "Account created! You can now log in." });
  } catch(err) {
    res.status(500).json({ error: cleanError(err) });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { upi, password } = req.body;
    const user = await db.get("SELECT * FROM users WHERE upi = ? AND password = ?", [upi, hashPassword(password)]);
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const token = crypto.randomBytes(16).toString("hex");
    await db.run("INSERT INTO sessions (token, upi) VALUES (?, ?)", [token, user.upi]);

    res.json({ token, upi: user.upi, isPro: user.isPro === 1 });
  } catch(err) {
    res.status(500).json({ error: cleanError(err) });
  }
});

app.post("/api/auth/subscribe", async (req, res) => {
  try {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    
    const session = await db.get("SELECT * FROM sessions WHERE token = ?", [token]);
    if (!session) return res.status(401).json({ error: "Unauthorized" });

    await db.run("UPDATE users SET isPro = 1 WHERE upi = ?", [session.upi]);
    res.json({ success: true, isPro: true });
  } catch(err) {
    res.status(500).json({ error: cleanError(err) });
  }
});


// ─── Stats ───
app.get("/api/stats", async (req, res) => {
  try {
    const count      = await contract.escrowCount();
    const volume     = await contract.totalFiatVolume();
    const feeVolume  = await contract.totalFeeVolume();
    res.json({
      escrowCount:    count.toString(),
      totalVolume:    volume.toString(),
      totalFeeVolume: feeVolume.toString(),
      contractAddress: CONTRACT_ADDRESS,
      relayAddress:   wallet.address,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Create Escrow ───
app.post("/api/escrow", async (req, res) => {
  try {
    const { buyerUpi, sellerUpi, amount, description, durationHours, feeAmount } = req.body;

    if (!buyerUpi || !sellerUpi || !amount || !description) {
      return res.status(400).json({ error: "Missing fields: buyerUpi, sellerUpi, amount, description" });
    }

    const amountRupees   = Math.floor(Number(amount));
    const feeRupees      = Math.floor(Number(feeAmount  || 0));
    const hours          = Math.max(6, Number(durationHours || 6));
    const durationSeconds = Math.floor(hours * 3600);

    console.log(`\n🆕  Creating escrow: ${buyerUpi} → ${sellerUpi} | ₹${amountRupees} | Fee: ₹${feeRupees} | ${hours}h | "${description}"`);

    const tx = await contract.createEscrow(
      buyerUpi,
      sellerUpi,
      amountRupees,
      description,
      durationSeconds,
      feeRupees
    );

    console.log(`   tx: ${tx.hash}`);
    const receipt = await tx.wait();

    // Parse escrow ID from event
    let escrowId = null;
    for (const log of receipt.logs) {
      try {
        const parsed = contract.interface.parseLog(log);
        if (parsed && parsed.name === "EscrowCreated") {
          escrowId = parsed.args[0].toString();
          break;
        }
      } catch {}
    }

    console.log(`   ✅  Escrow #${escrowId} created (${hours}h, fee ₹${feeRupees})`);

    res.json({
      success: true,
      escrowId,
      txHash: tx.hash,
      durationHours: hours,
      feeRupees,
      message: `Escrow #${escrowId} created successfully`,
    });
  } catch (err) {
    console.error("   ❌ ", err.message);
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Get Escrow ───
app.get("/api/escrow/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (!id || id < 1) return res.status(400).json({ error: "Invalid escrow ID" });

    const [buyerUpi, sellerUpi, amountRupees, state, description, deadline, feeRupees, durationSeconds] =
      await contract.getEscrow(id);

    if (!buyerUpi && !sellerUpi) {
      return res.status(404).json({ error: "Escrow not found" });
    }

    const stateLabels = ["AWAITING_DELIVERY", "COMPLETE", "DISPUTED", "RESOLVED", "EXPIRED"];
    const deadlineMs  = Number(deadline) * 1000;
    const now         = Date.now();
    const expired     = now >= deadlineMs && Number(state) === 0;
    const durHours    = Math.round(Number(durationSeconds) / 3600);

    res.json({
      id,
      buyerUpi,
      sellerUpi,
      amount:          amountRupees.toString(),
      feeRupees:       feeRupees.toString(),
      durationHours:   durHours,
      state:           Number(state),
      stateLabel:      stateLabels[Number(state)],
      description,
      deadline:        deadlineMs,
      deadlineISO:     new Date(deadlineMs).toISOString(),
      timeRemaining:   Math.max(0, deadlineMs - now),
      isExpired:       expired,
    });
  } catch (err) {
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Get Recent Escrows ───
app.get("/api/escrows", async (req, res) => {
  try {
    const count = await contract.escrowCount();
    const limit = Math.min(Number(count), 20); // Last 20 escrows
    const escrows = [];

    const stateLabels = ["AWAITING", "COMPLETE", "DISPUTED", "RESOLVED", "EXPIRED"];

    for (let i = Number(count); i > Number(count) - limit; i--) {
      const [buyerUpi, sellerUpi, amountRupees, state, description, deadline] = await contract.getEscrow(i);
      escrows.push({
        id: i,
        buyerUpi,
        sellerUpi,
        amount: amountRupees.toString(),
        stateLabel: stateLabels[Number(state)],
      });
    }

    res.json(escrows);
  } catch (err) {
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Get User Specific Escrows ───
app.get("/api/escrows/user", async (req, res) => {
  try {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    
    const session = await db.get("SELECT * FROM sessions WHERE token = ?", [token]);
    if (!session) return res.status(401).json({ error: "Unauthorized" });
    const upi = session.upi;

    const count = await contract.escrowCount();
    const escrows = [];
    const stateLabels = ["AWAITING", "COMPLETE", "DISPUTED", "RESOLVED", "EXPIRED"];

    // Fetch backwards (max 50 for performance to avoid rate limits)
    const limit = Math.min(Number(count), 50);

    for (let i = Number(count); i > Number(count) - limit; i--) {
      const [buyerUpi, sellerUpi, amountRupees, state, description, deadline, feeRupees, durationSeconds] = await contract.getEscrow(i);
      if (buyerUpi === upi || sellerUpi === upi) {
        escrows.push({
          id: i,
          role: buyerUpi === upi ? "Buyer" : "Seller",
          party: buyerUpi === upi ? sellerUpi : buyerUpi,
          amount: amountRupees.toString(),
          fee: feeRupees.toString(),
          stateLabel: stateLabels[Number(state)],
          description,
          deadline: Number(deadline) * 1000
        });
      }
    }

    res.json(escrows);
  } catch (err) {
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Confirm Delivery ───
app.post("/api/escrow/:id/confirm", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    console.log(`\n✅  Confirming delivery for escrow #${id}`);

    const tx = await contract.confirmDelivery(id);
    await tx.wait();

    console.log(`   ✅  Delivery confirmed, seller paid`);
    res.json({ success: true, txHash: tx.hash, message: `Escrow #${id} — delivery confirmed` });
  } catch (err) {
    console.error("   ❌ ", err.message);
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Raise Dispute ───
app.post("/api/escrow/:id/dispute", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { raisedByUpi } = req.body || {};

    console.log(`\n⚠️   Dispute raised on escrow #${id} by ${raisedByUpi || "unknown"}`);

    const tx = await contract.raiseDispute(id, raisedByUpi || "unknown");
    await tx.wait();

    console.log(`   ✅  Dispute registered`);
    res.json({ success: true, txHash: tx.hash, message: `Escrow #${id} — dispute raised` });
  } catch (err) {
    console.error("   ❌ ", err.message);
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Resolve Dispute (Admin) ───
app.post("/api/escrow/:id/resolve", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { releaseToBuyer } = req.body;

    if (typeof releaseToBuyer !== "boolean") {
      return res.status(400).json({ error: "releaseToBuyer must be a boolean" });
    }

    const action = releaseToBuyer ? "refunding buyer" : "releasing to seller";
    console.log(`\n⚖️   Resolving escrow #${id} — ${action}`);

    const tx = await contract.resolveDispute(id, releaseToBuyer);
    await tx.wait();

    console.log(`   ✅  Dispute resolved`);
    res.json({
      success: true,
      txHash: tx.hash,
      message: `Escrow #${id} — ${action}`,
    });
  } catch (err) {
    console.error("   ❌ ", err.message);
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Claim After Deadline ───
app.post("/api/escrow/:id/claim", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    console.log(`\n⏰  Claiming expired escrow #${id}`);

    const tx = await contract.claimAfterDeadline(id);
    await tx.wait();

    console.log(`   ✅  Escrow expired, funds released to seller`);
    res.json({ success: true, txHash: tx.hash, message: `Escrow #${id} — expired, seller paid` });
  } catch (err) {
    console.error("   ❌ ", err.message);
    res.status(500).json({ error: cleanError(err) });
  }
});

// ─── Helpers ───
function cleanError(err) {
  const msg = err.reason || err.message || "Unknown error";
  return msg.replace("execution reverted: ", "");
}

// ─── Start ───
app.listen(PORT, () => {
  console.log(`\n🚀  EscrowPay backend running on http://localhost:${PORT}`);
  console.log(`   API:      http://localhost:${PORT}/api/health`);
  console.log(`   Frontend: http://localhost:${PORT}/`);
  console.log(`   Contract: ${CONTRACT_ADDRESS}`);
  console.log(`   Network:  Base Sepolia\n`);
});
