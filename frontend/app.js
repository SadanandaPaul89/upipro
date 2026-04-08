/* ══════════════════════════════════════════════
   EscrowPay V4 — TrustPay UI Logic
   ══════════════════════════════════════════════ */

const API = window.location.origin + "/api";

// ─── On Load ───
document.addEventListener("DOMContentLoaded", () => {
  loadStats();
  loadRecentEscrows();
  setInterval(() => {
    loadStats();
    loadRecentEscrows();
  }, 30000);

  // Dynamic Amount Update for Summary Card
  const amountInput = document.getElementById("amount");
  if (amountInput) {
    amountInput.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) || 0;
      // In TrustPay design, "Platform fee" is fixed or calculated. We do 0% as requested.
      document.getElementById("summaryTotal").textContent = "₹" + val.toFixed(2);
    });
  }
});

// ══════════════════════════════════════════════
//  Stats
// ══════════════════════════════════════════════
async function loadStats() {
  try {
    const res = await fetch(`${API}/stats`);
    const data = await res.json();
    const countEl = document.getElementById("statCount");
    const balEl = document.getElementById("statBalance");
    
    if(countEl) countEl.textContent = data.escrowCount || "0";
    if(balEl) balEl.textContent = "₹ " + (data.totalVolume || "0");
    
    const baseLink = document.getElementById("basescanLink");
    if(baseLink && data.contractAddress) {
      baseLink.href = `https://sepolia.basescan.org/address/${data.contractAddress}`;
    }
  } catch (err) {
    console.warn("Could not load stats", err);
  }
}

// ══════════════════════════════════════════════
//  Recent Escrows
// ══════════════════════════════════════════════
async function loadRecentEscrows() {
  try {
    const res = await fetch(`${API}/escrows`);
    if (!res.ok) return;
    const data = await res.json();
    
    const tbody = document.getElementById("recentTxBody");
    if (!tbody) return;
    
    if (data.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:20px; color:var(--text-muted);">No transactions yet</td></tr>';
      return;
    }

    tbody.innerHTML = data.map(tx => `
      <tr onclick="document.getElementById('trackId').value = ${tx.id}; handleTrack(); window.scrollTo({top:0, behavior:'smooth'})">
        <td>#${tx.id}</td>
        <td>₹${tx.amount}</td>
        <td><span class="badge ${tx.stateLabel}">${tx.stateLabel}</span></td>
      </tr>
    `).join('');
  } catch (err) {
    console.warn("Could not load recent escrows", err);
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

    const txLink = `<a href="https://sepolia.basescan.org/tx/${result.txHash}" target="_blank" style="color:white; text-decoration:underline; font-weight:700;">View Tx ↗</a>`;
    toast(`✅ Escrow #${result.escrowId} created! ${txLink}`, "success", 5000);
    document.getElementById("sendForm").reset();
    document.getElementById("summaryTotal").textContent = "₹0.00";
    loadStats();
    
    // Automatically jump to track tab
    setTimeout(() => {
      document.getElementById("trackId").value = result.escrowId;
      switchTab("track");
      handleTrack();
    }, 1500);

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

    // Populate Results
    document.getElementById("resId").textContent = data.id;
    document.getElementById("resBuyer").textContent = data.buyerUpi;
    document.getElementById("resSeller").textContent = data.sellerUpi;
    document.getElementById("resAmount").textContent = "₹ " + data.amount;
    document.getElementById("resDesc").textContent = data.description;

    // Badge
    const stateLabels = ["AWAITING", "COMPLETE", "DISPUTED", "RESOLVED", "EXPIRED"];
    const badge = document.getElementById("resBadge");
    badge.className = "badge " + stateLabels[data.state];
    badge.textContent = stateLabels[data.state];

    // Countdown
    if (countdownInterval) clearInterval(countdownInterval);
    const countdownEl = document.getElementById("countdown");

    if (data.state === 0) {
      updateCountdown(countdownEl, data.deadline);
      countdownInterval = setInterval(() => updateCountdown(countdownEl, data.deadline), 1000);
    } else {
      countdownEl.textContent = "Ended";
    }

    // Actions
    const actionsEl = document.getElementById("escrowActions");
    actionsEl.innerHTML = "";

    if (data.state === 0) {
      actionsEl.innerHTML = `
        <button class="btn-primary" onclick="handleConfirm(${data.id})">Confirm Delivery</button>
        <button class="btn-outline-red" onclick="handleDispute(${data.id})">Raise Dispute</button>
      `;
      if (data.isExpired) {
        actionsEl.innerHTML += `
          <button class="btn-primary" onclick="handleClaim(${data.id})" style="background:var(--text-dark)">Claim Expired</button>
        `;
      }
    } else if (data.state === 2) {
      actionsEl.innerHTML = `<span style="font-size:0.85rem; color:var(--danger); font-weight:600;">Dispute Raised. Awaiting Admin Resolution.</span>`;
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
    el.textContent = "EXPIRED";
    el.style.color = "var(--danger)";
    if (countdownInterval) clearInterval(countdownInterval);
    return;
  }
  const h = Math.floor(remaining / 3600000);
  const m = Math.floor((remaining % 3600000) / 60000);
  const s = Math.floor((remaining % 60000) / 1000);
  el.textContent = `${h}h ${m}m ${s}s`;
  el.style.color = "var(--text-dark)";
}

// ══════════════════════════════════════════════
//  Contract State Exections
// ══════════════════════════════════════════════
async function handleConfirm(id) {
  try {
    toast("Confirming delivery...", "info");
    const res = await fetch(`${API}/escrow/${id}/confirm`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    toast(`✅ ${data.message}`, "success");
    handleTrack();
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
    toast(`✅ ${data.message}`, "success");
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
    toast(`✅ ${data.message}`, "success");
    loadStats();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  }
}

// ══════════════════════════════════════════════
//  UI Helpers
// ══════════════════════════════════════════════
let isAdminAuthed = false;

async function switchTab(name) {
  if (name === 'admin' && !isAdminAuthed) {
    const success = await verifyAdmin();
    if (!success) {
      toast("Unauthorized: You are not the admin.", "error");
      return; 
    }
    isAdminAuthed = true;
  }

  // Update nav buttons
  document.querySelectorAll(".nav-btn").forEach(t => t.classList.remove("active"));
  document.querySelector(`.nav-btn[data-tab="${name}"]`).classList.add("active");
  
  // Update views
  document.querySelectorAll(".tab-content").forEach(p => p.classList.remove("active"));
  document.getElementById(`tab-${name}`).classList.add("active");
}

async function verifyAdmin() {
  if (typeof window.ethereum === 'undefined') {
    toast("No Web3 wallet found. Please install MetaMask.", "error");
    return false;
  }
  
  try {
    toast("Please sign the MetaMask pop-up...", "info", 5000);
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    if (!accounts || accounts.length === 0) return false;
    
    const userAddress = accounts[0].toLowerCase();
    
    // Fetch real relay address from our backend
    const res = await fetch(`${API}/stats`);
    if (!res.ok) throw new Error("Failed to fetch backend settings");
    const data = await res.json();
    const adminAddress = (data.relayAddress || "").toLowerCase();
    
    if (userAddress === adminAddress) {
      toast(`✅ Verified as Admin: ${userAddress.substring(0,6)}...`, "success");
      return true;
    } else {
      return false;
    }
  } catch (err) {
    console.error(err);
    toast("Authorization failed or user rejected.", "error");
    return false;
  }
}

function setLoading(btn, loading) {
  if (loading) {
    btn._orig = btn.innerHTML;
    btn.innerHTML = 'Processing...';
    btn.disabled = true;
    btn.style.opacity = 0.7;
  } else {
    btn.innerHTML = btn._orig;
    btn.disabled = false;
    btn.style.opacity = 1;
  }
}

// ══════════════════════════════════════════════
//  QR Scanner — UPI Auto-fill
// ══════════════════════════════════════════════
let qrScanner = null;
let qrScannerRunning = false;

function openQrScanner() {
  const modal = document.getElementById("qrScannerModal");
  const statusEl = document.getElementById("qrStatus");

  modal.classList.remove("hidden");
  statusEl.className = "qr-status";
  statusEl.textContent = "Starting camera…";

  // Delay slightly so the modal CSS transition finishes before mounting video
  setTimeout(() => {
    qrScanner = new Html5Qrcode("qr-reader");

    Html5Qrcode.getCameras()
      .then((devices) => {
        if (!devices || devices.length === 0) {
          setQrStatus("No camera found on this device.", "error-msg");
          return;
        }

        // Prefer rear camera on mobile
        const cam = devices.find(d =>
          /back|rear|environment/i.test(d.label)
        ) || devices[devices.length - 1];

        statusEl.textContent = "Camera ready — scan a UPI QR code";

        return qrScanner.start(
          cam.id,
          { fps: 12, qrbox: { width: 240, height: 240 }, aspectRatio: 1.0 },
          (decodedText) => onQrSuccess(decodedText),
          () => {} // ignore per-frame errors
        );
      })
      .then(() => {
        qrScannerRunning = true;
        setQrStatus("Scanning… point at a UPI QR code.");
      })
      .catch((err) => {
        console.error("QR Scanner error:", err);
        const msg = err && err.message
          ? err.message
          : "Camera access denied. Allow camera permission and retry.";
        setQrStatus(msg, "error-msg");
      });
  }, 120);
}

function onQrSuccess(decodedText) {
  const upiId = extractUpiId(decodedText);

  if (!upiId) {
    setQrStatus("⚠️ Not a UPI QR code. Try again.", "error-msg");
    return;
  }

  // Fill the field
  const field = document.getElementById("sellerUpi");
  field.value = upiId;
  field.focus();

  setQrStatus(`✅ Detected: ${upiId}`, "success");
  toast(`✅ Seller UPI filled: ${upiId}`, "success");

  // Brief pause so the user sees the result, then close
  setTimeout(() => closeQrScanner(), 1200);
}

/**
 * Extracts UPI payee address (pa) from various QR formats:
 *  - upi://pay?pa=someone@bank&pn=Name&...
 *  - https://upi-uri.example/...?pa=...
 *  - Plain UPI ID strings like  someone@okicici
 */
function extractUpiId(raw) {
  if (!raw) return null;
  raw = raw.trim();

  // Try as URL (upi:// or https://)
  try {
    const url = new URL(raw);
    const pa = url.searchParams.get("pa");
    if (pa && pa.includes("@")) return pa.toLowerCase();
  } catch (_) { /* not a URL */ }

  // Fallback: plain UPI ID pattern (something@handle)
  const match = raw.match(/[a-zA-Z0-9._+-]+@[a-zA-Z0-9]+/);
  if (match) return match[0].toLowerCase();

  return null;
}

function closeQrScanner() {
  const modal = document.getElementById("qrScannerModal");

  if (qrScanner && qrScannerRunning) {
    qrScanner.stop()
      .catch(() => {}) // ignore stop errors
      .finally(() => {
        qrScanner = null;
        qrScannerRunning = false;
      });
  } else {
    qrScanner = null;
    qrScannerRunning = false;
  }

  modal.classList.add("hidden");

  // Reset the reader div so next open is clean
  const readerEl = document.getElementById("qr-reader");
  if (readerEl) readerEl.innerHTML = "";
}

function setQrStatus(msg, cls = "") {
  const el = document.getElementById("qrStatus");
  if (!el) return;
  el.className = "qr-status " + cls;
  el.textContent = msg;
}

// Close modal on Escape key
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeQrScanner();
});

// ══════════════════════════════════════════════
function toast(msg, type = "", timeout = 4000) {

  const c = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.innerHTML = msg; // allow HTML for links
  
  if(type === 'error') t.style.backgroundColor = 'var(--danger)';
  if(type === 'success') t.style.backgroundColor = 'var(--success)';
  
  c.appendChild(t);
  setTimeout(() => {
    t.style.opacity = 0;
    setTimeout(() => t.remove(), 300);
  }, timeout);
}
