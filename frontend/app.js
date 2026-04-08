/* ══════════════════════════════════════════════
   EscrowPay V4 — EscrowPay UI Logic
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

  // Update summary card whenever amount or plan changes
  const amountInput = document.getElementById("amount");
  if (amountInput) {
    amountInput.addEventListener("input", onPlanChange);
  }
  // Initialise summary for default plan
  onPlanChange();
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

    if (countEl) countEl.textContent = data.escrowCount || "0";
    if (balEl) balEl.textContent = "₹ " + (data.totalVolume || "0");

    const baseLink = document.getElementById("basescanLink");
    if (baseLink && data.contractAddress) {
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

// ──────────────────────────────────────────────
//  Holding Plan — Fee Calculator
// ──────────────────────────────────────────────

/**
 * Returns { hours, feeFlat } for the currently selected plan.
 * For "custom", feeFlat = ₹15 per day (min 6h enforced on-chain).
 */
function getSelectedPlan() {
  const sel = document.getElementById("holdingPlan");
  if (!sel) return { hours: 6, feeFlat: 0 };

  const val = sel.value;
  if (val === "custom") {
    const days = Math.min(30, Math.max(1, parseFloat(document.getElementById("customDays")?.value) || 1));
    const feeFlat = days * 15; // flat ₹15 per day
    return { hours: days * 24, feeFlat };
  }

  const opt = sel.options[sel.selectedIndex];
  return { hours: parseInt(val), feeFlat: parseFloat(opt.dataset.fee || "0") };
}

/** Compute total fee. If Pro, give 50% flat discount. */
function calculateFee(amount, feeFlat) {
  let fee = feeFlat;
  if (currentUser && currentUser.isPro) {
    fee = fee / 2; // 50% discount for PRO users
  }
  return fee;
}

/** Format hours into a human-readable label. */
function formatDuration(hours) {
  if (hours < 24)  return `${hours} hour${hours > 1 ? "s" : ""}`;
  if (hours < 168) return `${hours / 24} day${hours / 24 > 1 ? "s" : ""}`;
  return `${hours / 168} week${hours / 168 > 1 ? "s" : ""}`;
}

/** Called on plan change or amount input — refreshes the summary card. */
function onPlanChange() {
  const sel         = document.getElementById("holdingPlan");
  const customRow   = document.getElementById("customDaysRow");
  const customHint  = document.getElementById("customFeeHint");
  const isCustom    = sel && sel.value === "custom";

  // Show / hide custom days input
  if (customRow) customRow.classList.toggle("hidden", !isCustom);

  const { hours, feeFlat } = getSelectedPlan();
  const amount  = parseFloat(document.getElementById("amount")?.value) || 0;
  const fee     = calculateFee(amount, feeFlat);
  const total   = amount + fee;

  // Custom fee hint
  if (isCustom && customHint) {
    const days = parseFloat(document.getElementById("customDays")?.value) || 1;
    const flat  = days * 15;
    customHint.textContent = `Flat fee: ₹${flat}`;
  }

  // Update summary card
  const feeLabel    = document.getElementById("feeLabel");
  const summaryFee  = document.getElementById("summaryFee");
  const summaryPeriod = document.getElementById("summaryPeriod");
  const summaryTotal  = document.getElementById("summaryTotal");

  if (feeLabel)      feeLabel.textContent    = feeFlat > 0 ? `PLATFORM FEE` : "PLATFORM FEE (Standard — Free)";
  if (summaryFee)    summaryFee.textContent   = feeFlat > 0 ? `+₹${fee.toFixed(2)}` : "Free";
  if (summaryPeriod) summaryPeriod.textContent = `${formatDuration(hours)} — auto-release on expiry`;
  if (summaryTotal)  summaryTotal.textContent  = `₹${total.toFixed(2)}`;
}

// ──────────────────────────────────────────────
//  Send Money (Create Escrow)
// ──────────────────────────────────────────────
async function handleSend(e) {
  e.preventDefault();
  const btn = document.getElementById("sendBtn");

  const { hours, feeFlat } = getSelectedPlan();
  const amount  = parseFloat(document.getElementById("amount").value) || 0;
  const fee     = calculateFee(amount, feeFlat);

  // Validate custom days
  if (document.getElementById("holdingPlan").value === "custom") {
    const days = parseFloat(document.getElementById("customDays").value);
    if (!days || days < 1 || days > 30) return toast("Enter a custom duration between 1–30 days", "error");
  }

  const data = {
    buyerUpi:      document.getElementById("buyerUpi").value.trim(),
    sellerUpi:     document.getElementById("sellerUpi").value.trim(),
    amount:        document.getElementById("amount").value,
    description:   document.getElementById("desc").value.trim(),
    durationHours: hours,
    feeAmount:     fee,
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
    const feeNote = fee > 0 ? ` (+₹${fee} fee)` : "";
    toast(`✅ Escrow #${result.escrowId} created! ${feeNote} ${txLink}`, "success", 5000);
    document.getElementById("sendForm").reset();
    // Reset summary after form reset
    onPlanChange();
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

// Holds the currently previewed admin escrow ID
let _adminEscrowId = null;

// ── Admin: Lookup escrow by ID and show full details ──
async function handleAdminSearch() {
  const input = document.getElementById("adminId");
  const id = parseInt(input.value);
  if (!id || id < 1) return toast("Enter a valid Escrow ID", "error");

  const btn = document.getElementById("adminSearchBtn");
  setLoading(btn, true);

  try {
    const res = await fetch(`${API}/escrow/${id}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    _adminEscrowId = data.id;

    // Populate fields
    document.getElementById("adminResId").textContent     = data.id;
    document.getElementById("adminResAmount").textContent = "₹ " + data.amount;
    document.getElementById("adminResBuyer").textContent  = data.buyerUpi;
    document.getElementById("adminResSeller").textContent = data.sellerUpi;
    document.getElementById("adminResDesc").textContent   = data.description;
    document.getElementById("adminResDeadline").textContent =
      new Date(data.deadline).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

    // State badge — use same labels as the Track tab
    const stateLabels = ["AWAITING", "COMPLETE", "DISPUTED", "RESOLVED", "EXPIRED"];
    const label = stateLabels[data.state] || "UNKNOWN";
    const badge = document.getElementById("adminResBadge");
    badge.className = "badge " + label;
    badge.textContent = label;
    document.getElementById("adminResState").textContent = label;

    // Always show resolve buttons — admin has full override authority
    const resolveEl = document.getElementById("adminResolveActions");
    const noticeEl  = document.getElementById("adminNonDisputedNotice");

    resolveEl.style.display = "flex";

    // Show an informational notice for non-disputed states (buttons still visible)
    if (data.state !== 2) {
      noticeEl.classList.remove("hidden");
      noticeEl.textContent =
        data.state === 3 ? "ℹ️ Already RESOLVED — you can still override below."
        : data.state === 1 ? "ℹ️ Delivery was CONFIRMED — override if needed."
        : data.state === 4 ? "ℹ️ This escrow has EXPIRED — override if needed."
        : "ℹ️ No dispute raised yet — use caution when overriding.";
    } else {
      noticeEl.classList.add("hidden");
    }

    // Reveal the card
    document.getElementById("adminEscrowCard").classList.remove("hidden");
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
    document.getElementById("adminEscrowCard").classList.add("hidden");
    _adminEscrowId = null;
  } finally {
    setLoading(btn, false);
  }
}

async function handleResolve(releaseToBuyer) {
  const id = _adminEscrowId || parseInt(document.getElementById("adminId").value);
  if (!id || id < 1) return toast("Lookup an escrow first", "error");

  const btns = document.querySelectorAll("#adminResolveActions button");
  btns.forEach(b => { b.disabled = true; b.style.opacity = 0.6; });

  try {
    const action = releaseToBuyer ? "Refunding buyer…" : "Paying seller…";
    toast(action, "info");
    const res = await fetch(`${API}/escrow/${id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ releaseToBuyer }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    const txLink = `<a href="https://sepolia.basescan.org/tx/${data.txHash}" target="_blank" style="color:white;text-decoration:underline;font-weight:700;">View Tx ↗</a>`;
    toast(`✅ ${data.message} ${txLink}`, "success", 6000);
    loadStats();

    // Refresh the card to show RESOLVED state
    await handleAdminSearch();
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
    btns.forEach(b => { b.disabled = false; b.style.opacity = 1; });
  }
}

// ══════════════════════════════════════════════
//  Authentication & Profile
// ══════════════════════════════════════════════
let currentUser = null; // { upi, isPro }
let authToken = null;
let authMode = "login";

function openAuthModal() {
  document.getElementById("authModal").classList.remove("hidden");
}

function handleLogout() {
  currentUser = null;
  authToken = null;
  document.getElementById("navAuthBtn").textContent = "Login / Signup";
  document.getElementById("navAuthBtn").onclick = openAuthModal;
  
  // Clear history table
  const tbody = document.querySelector("#userHistoryTable tbody");
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 20px;">Log in to view history</td></tr>`;
  }
  
  toast("Logged out successfully", "success");
  switchTab("send"); // Return to dashboard
  onPlanChange(); // recalculate fees in case discount removed
}

function closeAuthModal() {
  document.getElementById("authModal").classList.add("hidden");
  document.getElementById("authForm").reset();
}

function toggleAuthMode() {
  authMode = authMode === "login" ? "signup" : "login";
  document.getElementById("authTitle").textContent = authMode === "login" ? "Log In" : "Sign Up";
  document.getElementById("authSubmitBtn").textContent = authMode === "login" ? "Log In" : "Create Account";
  document.getElementById("authToggle").textContent = authMode === "login" ? "Need an account? Sign up" : "Already have an account? Log in";
  document.getElementById("authDesc").textContent = authMode === "login" ? "Access your transaction history and subscription." : "Create an account to track transactions and save on fees.";
}

async function handleAuth(e) {
  e.preventDefault();
  const upi = document.getElementById("authUpi").value.trim();
  const password = document.getElementById("authPassword").value;
  const btn = document.getElementById("authSubmitBtn");

  setLoading(btn, true);
  try {
    const endpoint = authMode === "login" ? "/auth/login" : "/auth/signup";
    const res = await fetch(`${API}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upi, password })
    });
    const data = await res.json();
    
    if (!res.ok) throw new Error(data.error);

    if (authMode === "signup") {
      toast("Account created! Logging you in...", "success");
      authMode = "login";
      await handleAuth(e); // auto login
      return;
    }

    // Login successful
    authToken = data.token;
    currentUser = { upi: data.upi, isPro: data.isPro };
    
    toast(`Welcome back, ${data.upi}!`, "success");
    document.getElementById("navAuthBtn").textContent = "My Account";
    document.getElementById("navAuthBtn").onclick = () => switchTab('profile');
    
    // Auto fill sender if on Dashboard
    const buyerInput = document.getElementById("buyerUpi");
    if (buyerInput && !buyerInput.value) {
      buyerInput.value = data.upi;
    }

    closeAuthModal();
    onPlanChange(); // recalculate fees in case discount applies
    
  } catch (err) {
    toast(`❌ ${err.message}`, "error");
  } finally {
    setLoading(btn, false);
  }
}

function openSubscribeModal() {
  document.getElementById("subscribeModal").classList.remove("hidden");
}

function closeSubscribeModal() {
  document.getElementById("subscribeModal").classList.add("hidden");
}

async function handleUpgrade() {
  if (!authToken) {
    closeSubscribeModal();
    return openAuthModal();
  }
  
  const btns = document.querySelectorAll("#subscribeModal button");
  btns.forEach(b => setLoading(b, true));
  
  try {
    const res = await fetch(`${API}/auth/subscribe`, {
      method: "POST",
      headers: { "Authorization": authToken }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    
    toast("✨ Upgraded to PRO successfully!", "success");
    currentUser.isPro = true;
    loadProfile();
    onPlanChange(); // instantly triggers 50% discount on form
    closeSubscribeModal();
  } catch(err) {
    toast(`❌ ${err.message}`, "error");
  } finally {
    btns.forEach(b => setLoading(b, false));
  }
}

async function loadProfile() {
  if (!currentUser) return;
  
  // Render Subscription status
  const statusEl = document.getElementById("subStatus");
  const perksEl = document.getElementById("proPerks");
  const upgradeBtn = document.getElementById("upgradeBtn");
  
  if (currentUser.isPro) {
    statusEl.innerHTML = `You are on the <strong>PRO</strong> plan.`;
    perksEl.classList.remove("hidden");
    upgradeBtn.classList.add("hidden");
  } else {
    statusEl.innerHTML = `You are on the <strong>STANDARD</strong> plan.`;
    perksEl.classList.add("hidden");
    upgradeBtn.classList.remove("hidden");
  }

  // Fetch History
  try {
    const res = await fetch(`${API}/escrows/user`, {
      headers: { "Authorization": authToken }
    });
    if (!res.ok) throw new Error("Failed to load history");
    const history = await res.json();
    
    const tbody = document.querySelector("#userHistoryTable tbody");
    tbody.innerHTML = "";
    
    if (history.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 20px;">No transactions yet.</td></tr>`;
      return;
    }
    
    history.forEach(tx => {
      const isSender = tx.role === "Buyer";
      const badgeClass = isSender ? "AWAITING" : "COMPLETE"; // simple color code
      
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>#${tx.id}</strong></td>
        <td><span class="badge ${badgeClass}">${tx.role}</span></td>
        <td>${tx.party}</td>
        <td>₹${tx.amount}</td>
        <td>₹${tx.fee}</td>
        <td><span class="badge ${tx.stateLabel}">${tx.stateLabel}</span></td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error(err);
  }
}

// ══════════════════════════════════════════════
//  UI Helpers
// ══════════════════════════════════════════════
let isAdminAuthed = false;

// ─── Tab Switching ───
async function switchTab(name) {
  if (name === 'admin' && !isAdminAuthed) {
    const success = await verifyAdmin();
    if (!success) return; // verifyAdmin handles the toasts
    isAdminAuthed = true;
  }
  document.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach(el => el.classList.remove("active"));
  
  const contentEl = document.getElementById(name + "-container") || document.getElementById(`tab-${name}`);
  if (contentEl) contentEl.classList.add("active");
  const btnEl = document.querySelector(`.nav-btn[onclick="switchTab('${name}')"]`) || document.querySelector(`.nav-btn[data-tab="${name}"]`);
  if (btnEl) btnEl.classList.add("active");

  if (name === "profile" && currentUser) {
    loadProfile();
  }
}

async function verifyAdmin() {
  try {
    if (!window.ethereum) {
      toast("Please install MetaMask to access the Admin Panel.", "error");
      return false;
    }
    
    // Explicitly prompt the user to sign
    toast("Please sign the MetaMask pop-up...", "info");
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    
    if (!accounts || accounts.length === 0) {
      toast("No accounts returned from MetaMask.", "error");
      return false;
    }
    
    const userAddress = accounts[0].toLowerCase();
    
    // Fetch backend relay address to compare
    const res = await fetch(`${API}/stats`);
    const data = await res.json();
    if (!data.relayAddress) {
      toast("Could not fetch the Admin Relay address from backend.", "error");
      return false;
    }

    const adminAddress = data.relayAddress.toLowerCase();

    if (userAddress !== adminAddress) {
      console.warn("MetaMask Admin Auth Failed: User Wallet", userAddress, "!= Authorized", adminAddress);
      toast(`Access Denied! Connected wallet (${userAddress.substring(0, 6)}...) is not the authorized Admin.`, "error", 4000);
      return false;
    }
    
    toast(`✅ Verified as Admin: ${userAddress.substring(0, 6)}...`, "success");
    return true;
  } catch(err) {
    console.error(err);
    if (err.code === 4001) {
      toast("MetaMask authentication cancelled by user.", "error");
    } else {
      toast("MetaMask authentication failed: " + err.message, "error");
    }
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
          () => { } // ignore per-frame errors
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
      .catch(() => { }) // ignore stop errors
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

  if (type === 'error') t.style.backgroundColor = 'var(--danger)';
  if (type === 'success') t.style.backgroundColor = 'var(--success)';

  c.appendChild(t);
  setTimeout(() => {
    t.style.opacity = 0;
    setTimeout(() => t.remove(), 300);
  }, timeout);
}
