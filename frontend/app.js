/* ══════════════════════════════════════════════
   EscrowPay V2 — Frontend Logic (API-based)
   No MetaMask. All calls go to the Express backend.
   ══════════════════════════════════════════════ */

const API = window.location.origin + "/api";

// ─── On Load ───
document.addEventListener("DOMContentLoaded", () => {
  createParticles();
  loadStats();
  setInterval(loadStats, 30000); // refresh stats every 30s
});

// ══════════════════════════════════════════════
//  Stats
// ══════════════════════════════════════════════
async function loadStats() {
  try {
    const res = await fetch(`${API}/stats`);
    const data = await res.json();
    document.getElementById("statCount").textContent = data.escrowCount || "0";
    document.getElementById("statBalance").textContent = "₹ " + (data.totalVolume || "0");

    // Set basescan link
    const link = document.getElementById("footerLink");
    if (data.contractAddress) {
      link.href = `https://sepolia.basescan.org/address/${data.contractAddress}`;
    }
  } catch {
    document.getElementById("statCount").textContent = "—";
    document.getElementById("statBalance").textContent = "—";
  }
}

// ══════════════════════════════════════════════
//  Send Money (Create Escrow)
// ══════════════════════════════════════════════
async function handleSend(e) {
  e.preventDefault();
  const btn = document.getElementById("sendBtn");
  const data = {
    buyerUpi: document.getElementById("buyerUpi").value.trim(),
    sellerUpi: document.getElementById("sellerUpi").value.trim(),
    amount: document.getElementById("amount").value,
    description: document.getElementById("desc").value.trim(),
  };

  if (!data.buyerUpi || !data.sellerUpi || !data.amount || !data.description) {
    return toast("Fill all fields", "error");
  }

  setLoading(btn, true);
  try {
    const res = await fetch(`${API}/escrow`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await res.json();

    if (!res.ok) throw new Error(result.error);

    toast(`✅ Escrow #${result.escrowId} created! Funds locked for 6 hours.`, "success");
    document.getElementById("sendForm").reset();
    loadStats();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  } finally {
    setLoading(btn, false);
  }
}

// ══════════════════════════════════════════════
//  Track Escrow
// ══════════════════════════════════════════════
let countdownInterval = null;

async function handleTrack() {
  const id = parseInt(document.getElementById("trackId").value);
  if (!id || id < 1) return toast("Enter a valid escrow ID", "error");

  try {
    const res = await fetch(`${API}/escrow/${id}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    // Populate card
    document.getElementById("resId").textContent = data.id;
    document.getElementById("resBuyer").textContent = data.buyerUpi;
    document.getElementById("resSeller").textContent = data.sellerUpi;
    document.getElementById("resAmount").textContent = "₹ " + data.amount;
    document.getElementById("resDesc").textContent = data.description;

    // Badge
    const badgeClasses = ["badge-awaiting", "badge-complete", "badge-disputed", "badge-resolved", "badge-expired"];
    const badge = document.getElementById("resBadge");
    badge.className = "badge " + badgeClasses[data.state];
    badge.textContent = data.stateLabel;

    // Countdown
    if (countdownInterval) clearInterval(countdownInterval);
    const countdownEl = document.getElementById("countdown");

    if (data.state === 0) {
      updateCountdown(countdownEl, data.deadline);
      countdownInterval = setInterval(() => updateCountdown(countdownEl, data.deadline), 1000);
    } else {
      countdownEl.textContent = "";
      countdownEl.className = "countdown";
    }

    // Action buttons
    const actionsEl = document.getElementById("escrowActions");
    actionsEl.innerHTML = "";

    if (data.state === 0) {
      actionsEl.innerHTML = `
        <button class="btn btn-success" onclick="handleConfirm(${data.id})">✅ Confirm Delivery</button>
        <button class="btn btn-warning" onclick="handleDispute(${data.id})">⚠️ Raise Dispute</button>
      `;
      if (data.isExpired) {
        actionsEl.innerHTML += `
          <button class="btn btn-primary" onclick="handleClaim(${data.id})" style="margin-top:8px;">⏰ Claim (Expired)</button>
        `;
      }
    } else if (data.state === 2) {
      actionsEl.innerHTML = `<p style="color:var(--text3);font-size:0.82rem;">⚖️ This escrow is disputed. An admin will resolve it.</p>`;
    }

    document.getElementById("escrowCard").classList.remove("hidden");
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
    document.getElementById("escrowCard").classList.add("hidden");
  }
}

function updateCountdown(el, deadlineMs) {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) {
    el.textContent = "⏰ EXPIRED";
    el.className = "countdown urgent";
    if (countdownInterval) clearInterval(countdownInterval);
    return;
  }
  const h = Math.floor(remaining / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  const s = Math.floor((remaining % 60000) / 1000);
  el.textContent = `⏱ ${h}h ${m}m ${s}s`;
  el.className = remaining < 1800000 ? "countdown urgent" : "countdown";
}

// ══════════════════════════════════════════════
//  Actions
// ══════════════════════════════════════════════
async function handleConfirm(id) {
  try {
    toast("Confirming delivery...", "info");
    const res = await fetch(`${API}/escrow/${id}/confirm`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    toast(`✅ ${data.message}`, "success");
    handleTrack(); // refresh
    loadStats();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  }
}

async function handleDispute(id) {
  const buyerUpi = document.getElementById("resBuyer")?.textContent || "unknown";
  try {
    toast("Raising dispute...", "info");
    const res = await fetch(`${API}/escrow/${id}/dispute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raisedByUpi: buyerUpi }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    toast(`⚠️ ${data.message}`, "success");
    handleTrack();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  }
}

async function handleClaim(id) {
  try {
    toast("Claiming expired escrow...", "info");
    const res = await fetch(`${API}/escrow/${id}/claim`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    toast(`⏰ ${data.message}`, "success");
    handleTrack();
    loadStats();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  }
}

async function handleResolve(releaseToBuyer) {
  const id = parseInt(document.getElementById("adminId").value);
  if (!id || id < 1) return toast("Enter a valid escrow ID", "error");

  try {
    const action = releaseToBuyer ? "Refunding buyer..." : "Paying seller...";
    toast(action, "info");
    const res = await fetch(`${API}/escrow/${id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ releaseToBuyer }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    toast(`⚖️ ${data.message}`, "success");
    loadStats();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  }
}

// ══════════════════════════════════════════════
//  UI Helpers
// ══════════════════════════════════════════════
function switchTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  document.querySelector(`[data-tab="${name}"]`).classList.add("active");
  document.getElementById(`panel-${name}`).classList.add("active");
}

function setLoading(btn, loading) {
  if (loading) {
    btn._orig = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span> Processing...';
    btn.disabled = true;
  } else {
    btn.innerHTML = btn._orig;
    btn.disabled = false;
  }
}

function toast(msg, type = "info") {
  const c = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => t.remove(), 300);
  }, 4500);
}

function createParticles() {
  const c = document.getElementById("particles");
  const colors = ["rgba(108,92,231,0.25)", "rgba(0,206,201,0.2)", "rgba(162,155,254,0.15)"];
  for (let i = 0; i < 25; i++) {
    const p = document.createElement("div");
    p.className = "particle";
    const s = Math.random() * 3.5 + 1.5;
    p.style.width = s + "px";
    p.style.height = s + "px";
    p.style.left = Math.random() * 100 + "%";
    p.style.background = colors[Math.floor(Math.random() * colors.length)];
    p.style.animationDuration = (Math.random() * 18 + 12) + "s";
    p.style.animationDelay = (Math.random() * 12) + "s";
    c.appendChild(p);
  }
}
