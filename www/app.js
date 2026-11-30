/**
 * Cali v0.13.1 — Canonical UI Controller (www/app.js)
 * Offline-first, 4-pillar thumb-zone navigation, 3-step onboarding,
 * multi-thread encrypted chats with live Pop-Up <-> Main App sync,
 * event-driven FLAG_SECURE, and dual-AudioContext Cali Sight.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const capPlugins = (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};

  const st = {
    hasVault: false, bioAvail: false, bioEnrolled: false, importedEnv: null,
    authMode: "unlock", obStep: 1, obName: "", obLoc: "Quezon City", obPass: "", obK0: "",
    pillar: "today", todayTab: "flow", coreTab: "graph", studioTab: "artifacts", systemTab: "lan",
    privacy: "private", stealth: false, popupMode: false, hudWakeLock: null,
    ov: { overlayGranted: false, orbRunning: false, isPopup: false, ringerSilent: false, dndActive: false },
    weather: null, calamity: { active: false }, calamityOpen: false, telemetry: null, greeting: "",
    pendingAction: null, pendingPopup: false,
    chatOpen: false, chatLoading: false, chatChips: [], attachImg: null, attachName: "", lastPrompt: "",
    cvOpen: false, cvArtId: null, cvMode: "preview", cvSkill: "", cvTwoPass: true,
    skillsTab: "installed", ghDiv: "engineering", ghItems: [], ghLoading: false,
    lanWifi: null, lanDevices: [], lanScanning: false, calEvents: [], contacts: [],
    showKeys: false, updateInfo: null, detailOpen: false, historyOpen: false,
    voiceOpen: false, voiceMicOn: false, sightOpen: false, sightMode: "guide", sightTorch: false, sightLiveOn: false
  };

  let coreRaf = null;
  let liveWs = null, micCtx = null, playCtx = null, micStream = null, micProc = null, micSink = null, nextPlay = 0, voiceReady = false, resumeHandle = "";
  let sightStream = null, sightTrack = null, sightTimer = null, sightPrevGray = null;

  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c])); }
  function toast(msg) {
    const root = $("toast-root"); if (!root) return;
    const el = document.createElement("div"); el.className = "toast";
    el.innerHTML = '<span class="dot"></span><span class="truncate">' + esc(msg) + '</span>';
    root.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .2s"; setTimeout(() => el.remove(), 220); }, 2600);
  }
  function maskKey(k) { const s = String(k || "").trim(); if (!s) return ""; if (st.showKeys) return s; return s.length > 10 ? (s.slice(0, 5) + "••••" + s.slice(-4)) : "••••••"; }

  // =========================================================================
  // 1. EVENT-DRIVEN FLAG_SECURE + GLOBAL OLED CINEMA STEALTH
  // =========================================================================
  function syncScreenSecurity() {
    if (!window.CaliVault.isUnlocked()) return;
    const sensitive = (st.pillar === "today" && st.todayTab === "journal") || (st.pillar === "system" && st.systemTab === "brain");
    window.CaliVault.applyScreenSecurity(sensitive);
  }

  async function setGlobalStealth(on, silentToast) {
    st.stealth = Boolean(on);
    document.body.classList.toggle("cinema-stealth", st.stealth);
    $("btn-stealth").classList.toggle("btn-soft", st.stealth);
    $("chat-stealth-pill").classList.toggle("hidden", !st.stealth);
    await window.CaliBrain.setStealthBrightness(st.stealth, 0.02);
    if (!silentToast) toast(st.stealth ? "App-Wide OLED Stealth On (2% brightness)" : "Cinema Stealth Off");
  }

  function applyPopupHost(isPopup) {
    st.popupMode = Boolean(isPopup);
    document.body.classList.toggle("popup-host", st.popupMode);
    $("popup-grab").classList.toggle("hidden", !st.popupMode);
    $("btn-chat-expand").classList.toggle("hidden", !st.popupMode);
    if (st.popupMode && (st.ov.ringerSilent || st.ov.dndActive)) setGlobalStealth(true, true);
  }

  // =========================================================================
  // 2. AUTHENTICATION: LOCK SCREEN & 3-STEP FIRST-TIME ONBOARDING
  // =========================================================================
  function renderAuth() {
    const unlocked = window.CaliVault.isUnlocked();
    $("overlay-auth").classList.toggle("hidden", unlocked);
    if (unlocked) return;
    const body = $("auth-body");
    const logoMark = '<div style="width:58px;height:58px;margin:0 auto;border-radius:18px;background:#5B46C6;display:flex;align-items:center;justify-content:center;box-shadow:0 12px 34px rgba(91,70,198,0.45);"><svg width="34" height="34" viewBox="0 0 64 64" fill="none"><rect x="17" y="25" width="7" height="14" rx="3.5" fill="#FFFFFF" opacity="0.72"/><rect x="28.5" y="15.5" width="7" height="33" rx="3.5" fill="#FFFFFF"/><rect x="40" y="21" width="7" height="22" rx="3.5" fill="#FFFFFF" opacity="0.9"/></svg></div>';

    if (st.authMode === "unlock" && (st.hasVault || st.importedEnv)) {
      body.innerHTML = [
        '<div class="stack-lg" style="margin:auto 0;">',
        '  <div class="stack" style="text-align:center;">' + logoMark + '<h1 class="h-title" style="font-size:22px;margin-top:6px;">Unlock Cali Vault</h1><p class="sub-txt">' + (st.importedEnv ? "Imported cali-vault.enc.json ready — enter passphrase" : "Zero-Knowledge PBKDF2-600k + AES-256-GCM") + '</p></div>',
        '  <form id="unlock-form" class="card stack">',
        (st.bioAvail && st.bioEnrolled && !st.importedEnv ? '<button id="btn-bio-go" type="button" class="btn btn-lg btn-primary w-full">Unlock with Fingerprint / Face ID</button>' : ""),
        '    <input id="inp-unlock-pass" type="password" class="inp" placeholder="Enter master vault passphrase..." autocomplete="current-password" />',
        '    <button type="submit" class="btn btn-lg ' + (st.bioAvail && st.bioEnrolled && !st.importedEnv ? "" : "btn-primary") + ' w-full">Unlock Vault</button>',
        '    <div class="flex items-center justify-between" style="padding-top:6px;border-top:1px solid var(--border-sub);">',
        '      <label class="text-acc" style="font-size:11.5px;font-weight:600;cursor:pointer;">Import cali-vault.enc.json<input id="inp-auth-import" type="file" accept=".json" class="hidden" /></label>',
        '      <button id="btn-to-onboard" type="button" class="text-sec" style="font-size:11.5px;text-decoration:underline;">New Setup</button>',
        '    </div>',
        '  </form>',
        '</div>',
        '<div class="mono text-mut" style="text-align:center;font-size:10.5px;">cali.dev • v0.13.1 • RAM-Only CryptoKey</div>'
      ].join("");
      if ($("btn-bio-go")) $("btn-bio-go").addEventListener("click", triggerBiometricUnlock);
      $("unlock-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const pass = ($("inp-unlock-pass").value || "").trim(); if (!pass) return toast("Enter your passphrase");
        toast("Decrypting AES-256-GCM vault...");
        try { await window.CaliVault.unlock(pass, st.importedEnv); st.importedEnv = null; await onVaultUnlocked(); }
        catch (err) { toast(err.message); }
      });
      $("inp-auth-import").addEventListener("change", handleVaultFilePick);
      $("btn-to-onboard").addEventListener("click", () => { st.authMode = "onboard"; st.obStep = 1; renderAuth(); });
    } else {
      const s = st.obStep;
      let stepHtml = "";
      if (s === 1) {
        stepHtml = '<div class="stack"><h1 class="h-title" style="font-size:22px;">Meet Cali.</h1><p class="sub-txt">Zero-bridge, zero-knowledge Android AI companion. Personalize your profile or restore an existing backup.</p><div class="card stack"><input id="ob-name" class="inp" placeholder="Your name (e.g. Mark)" value="' + esc(st.obName) + '" /><input id="ob-loc" class="inp" placeholder="City (e.g. Quezon City)" value="' + esc(st.obLoc) + '" /><label class="btn btn-soft w-full" style="height:40px;">Import cali-vault.enc.json Instead<input id="inp-auth-import" type="file" accept=".json" class="hidden" /></label></div></div>';
      } else if (s === 2) {
        stepHtml = '<div class="stack"><h1 class="h-title" style="font-size:22px;">Seal Your Vault.</h1><p class="sub-txt">Your keys, encrypted chats, Memory Core, and Journal stay sealed locally with AES-256-GCM.</p><div class="card stack"><input id="ob-p1" type="password" class="inp" placeholder="Create Master Passphrase (min 4 chars)" value="' + esc(st.obPass) + '" /><input id="ob-p2" type="password" class="inp" placeholder="Confirm Master Passphrase" value="' + esc(st.obPass) + '" /></div></div>';
      } else {
        stepHtml = '<div class="stack"><h1 class="h-title" style="font-size:22px;">Connect AI Brain.</h1><p class="sub-txt">Add your primary Gemini API key (K0). You can add K1–K4 workers, Emergency Backup, or Local .gguf anytime in System -&gt; Brain.</p><div class="card stack"><input id="ob-k0" type="password" class="inp mono" placeholder="Gemini API Key K0 (optional now)" value="' + esc(st.obK0) + '" /><p class="sub-txt">Models auto-detect cleanly after entering Cali.</p></div></div>';
      }
      body.innerHTML = [
        '<div class="stack-lg">',
        '  <div class="flex items-center justify-between">' + logoMark.replace("58px", "42px").replace("58px", "42px").replace("margin:0 auto;", "") + (st.hasVault ? '<button id="btn-to-unlock" type="button" class="btn btn-sm">Back to Unlock</button>' : '<span class="pill mono">STEP ' + s + ' / 3</span>') + '</div>',
        '  <div class="grid-3">' + [1, 2, 3].map((n) => '<div style="height:5px;border-radius:999px;background:' + (n <= s ? "var(--accent-primary)" : "var(--border-sub)") + ';"></div>').join("") + '</div>',
        stepHtml,
        '</div>',
        '<div class="flex gap-2">' + (s > 1 ? '<button id="ob-prev" type="button" class="btn btn-lg">Back</button>' : "") + '<button id="ob-next" type="button" class="btn btn-lg btn-primary flex-1">' + (s < 3 ? "Continue" : "Seal Vault &amp; Enter Cali") + '</button></div>'
      ].join("");
      if ($("inp-auth-import")) $("inp-auth-import").addEventListener("change", handleVaultFilePick);
      if ($("btn-to-unlock")) $("btn-to-unlock").addEventListener("click", () => { st.authMode = "unlock"; renderAuth(); });
      if ($("ob-prev")) $("ob-prev").addEventListener("click", () => { st.obStep = Math.max(1, st.obStep - 1); renderAuth(); });
      $("ob-next").addEventListener("click", async () => {
        if (s === 1) { st.obName = ($("ob-name").value || "").trim(); st.obLoc = ($("ob-loc").value || "Quezon City").trim(); st.obStep = 2; renderAuth(); return; }
        if (s === 2) {
          const p1 = ($("ob-p1").value || "").trim(), p2 = ($("ob-p2").value || "").trim();
          if (p1.length < 4) return toast("Passphrase must be at least 4 characters");
          if (p1 !== p2) return toast("Passphrases do not match");
          st.obPass = p1; st.obStep = 3; renderAuth(); return;
        }
        st.obK0 = ($("ob-k0").value || "").trim();
        toast("Deriving AES-256-GCM key & sealing vault...");
        try {
          await window.CaliVault.initialize(st.obPass, { userName: st.obName, locationLabel: st.obLoc, apiKey: st.obK0 });
          st.hasVault = true; st.obPass = "";
          await onVaultUnlocked();
        } catch (err) { toast(err.message); }
      });
    }
  }

  async function handleVaultFilePick(e) {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (parsed.format !== "cali-encrypted-vault") throw new Error("Not a valid cali-vault.enc.json file.");
      st.importedEnv = parsed; st.authMode = "unlock"; renderAuth();
      toast("Loaded " + f.name + " — enter passphrase to unlock");
    } catch (err) { toast(err.message); }
    e.target.value = "";
  }

  async function triggerBiometricUnlock() {
    try { await window.CaliVault.unlockWithBiometric(); await onVaultUnlocked(); }
    catch (err) { toast(err.message || "Biometric canceled — use passphrase"); }
  }

  // =========================================================================
  // 3. PILLAR RENDERERS (TODAY / CORE / STUDIO / SYSTEM)
  // =========================================================================
  function renderToday(b) {
    const tasks = b.workspace.tasks || [];
    const flowItems = tasks.filter((t) => t.kind !== "note");
    const noteItems = tasks.filter((t) => t.kind === "note");
    const jrnItems = b.workspace.journal_entries || [];
    const decs = b.workspace.pending_decisions || [];
    const activeJob = (b.workspace.research_jobs || []).find((j) => j.status === "IN_PROGRESS" || j.status === "WAITING_FOR_KEY_REFRESH");

    let wsHtml = "";
    if (st.todayTab === "flow" || st.todayTab === "notes") {
      const list = st.todayTab === "flow" ? flowItems : noteItems;
      const doneCnt = list.filter((t) => t.done).length;
      wsHtml = '<form id="ws-add-form" class="flex gap-15"><input id="ws-add-inp" class="inp inp-sm flex-1" placeholder="' + (st.todayTab === "flow" ? "Add reminder to Flow..." : "Capture quick note...") + '" /><button type="submit" class="btn btn-sm btn-primary shrink-0">Add</button>' + (doneCnt ? '<button id="btn-clear-done" type="button" class="btn btn-sm shrink-0">Clear Done</button>' : "") + '</form>';
      wsHtml += list.length ? list.map((t) => '<div class="row-item"><button type="button" data-tog-t="' + esc(t.id) + '" class="btn btn-sm ' + (t.done ? "btn-primary" : "") + '" style="width:26px;height:26px;padding:0;border-radius:8px;">' + (t.done ? "✓" : "") + '</button><div class="flex-1" style="font-size:13px;' + (t.done ? "text-decoration:line-through;opacity:0.5;" : "") + '">' + esc(t.text) + (t.due_at ? '<div class="mono text-mut" style="font-size:10px;">' + esc(t.due_at) + '</div>' : "") + '</div><button type="button" data-del-t="' + esc(t.id) + '" class="text-mut" style="font-size:14px;padding:4px;">&times;</button></div>').join("") : '<p class="sub-txt" style="padding:8px 2px;">All clear here.</p>';
    } else if (st.todayTab === "calendar") {
      wsHtml = '<div class="flex justify-between items-center"><span class="sub-txt">On-Device Android Calendar (7 days)</span><div class="flex gap-1"><button id="btn-cal-sync" type="button" class="btn btn-sm btn-soft">Sync</button><button id="btn-cal-add" type="button" class="btn btn-sm">+ Event</button></div></div>';
      wsHtml += st.calEvents.length ? st.calEvents.map((e) => '<div class="row-item"><div class="flex-1"><div style="font-size:13px;font-weight:600;">' + esc(e.title) + '</div><div class="sub-txt">' + new Date(e.startMs).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + (e.location ? " • " + esc(e.location) : "") + '</div></div></div>').join("") : '<p class="sub-txt" style="padding:8px 2px;">Tap Sync to load upcoming events (zero OAuth).</p>';
    } else {
      if (st.privacy === "shared") {
        wsHtml = '<div style="padding:18px;text-align:center;"><div class="s-title">Private Journal Hidden</div><p class="sub-txt" style="margin-top:4px;">Switch top-right pill back to Private to unlock.</p></div>';
      } else {
        wsHtml = '<form id="jrn-add-form" class="flex gap-15"><input id="jrn-add-inp" class="inp inp-sm flex-1" placeholder="Log private encrypted reflection..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Log</button></form>';
        wsHtml += jrnItems.length ? jrnItems.slice(0, 8).map((j) => '<div class="card-sm stack" style="gap:4px;"><div class="flex justify-between mono text-mut" style="font-size:10px;"><span>' + new Date(j.timestamp).toLocaleDateString() + '</span><span class="text-acc">' + esc(j.mood || "Private") + '</span></div><div style="font-size:13px;font-weight:600;">' + esc(j.title || "Reflection") + '</div><p class="sub-txt">' + esc(j.raw_text) + '</p></div>').join("") : '<p class="sub-txt" style="padding:8px 2px;">Your AES-256-GCM encrypted reflections stay strictly private.</p>';
      }
    }

    const wxTxt = st.weather ? (st.weather.temp + "°C " + st.weather.status + " • " + st.weather.location) : ((b.profile.location && b.profile.location.label) || "Local");
    const batTxt = st.telemetry && st.telemetry.batteryPct !== null ? (st.telemetry.batteryPct + "%" + (st.telemetry.isCharging ? " ⚡" : "")) : "";
    const calamityHtml = st.calamity && st.calamity.active ? '<section class="card" style="border-color:rgba(251,191,36,0.4);background:rgba(251,191,36,0.09);"><div class="flex items-center justify-between gap-2"><div class="s-title truncate" style="color:var(--warn);">' + esc(st.calamity.headline) + '</div><button id="btn-calam-tog" type="button" class="btn btn-sm">' + (st.calamityOpen ? "Hide" : "Hotlines") + '</button></div>' + (st.calamityOpen ? '<div class="stack" style="margin-top:8px;">' + (st.calamity.guidelines || []).map((g) => '<div class="sub-txt">&bull; ' + esc(g) + '</div>').join("") + '<div class="flex wrap gap-15">' + (st.calamity.hotlines || []).map((hl) => '<button type="button" class="btn btn-sm" data-dial="' + esc(hl.num) + '">' + esc(hl.label) + '</button>').join("") + '</div></div>' : "") + '</section>' : "";
    const decHtml = decs.length ? '<section class="accent-card flex items-center justify-between gap-2"><div class="flex-1"><div class="mono text-acc" style="font-size:10px;">PENDING DECISION (' + decs.length + ')</div><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(decs[0].title) + '</div>' + (decs[0].after_value ? '<div class="sub-txt truncate">' + esc(decs[0].before_value || "") + " -> " + esc(decs[0].after_value) + '</div>' : "") + '</div><div class="flex gap-1 shrink-0"><button id="btn-dec-ok" type="button" class="btn btn-sm btn-primary">Approve</button><button id="btn-dec-no" type="button" class="btn btn-sm">Skip</button></div></section>' : "";
    const resHtml = activeJob ? '<button id="btn-jump-res" type="button" class="card w-full flex items-center justify-between gap-2" style="text-align:left;"><div class="flex-1"><div class="mono text-acc" style="font-size:10px;">DEEP RESEARCH • ' + esc(activeJob.status) + '</div><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(activeJob.topic) + '</div></div><span class="btn btn-sm btn-soft">View</span></button>' : "";

    return [
      '<section class="stack" style="gap:4px;">',
      '  <div class="flex justify-between mono text-sec" style="font-size:10.5px;"><span class="truncate">' + esc(wxTxt) + '</span><span>' + esc(batTxt) + '</span></div>',
      '  <h1 class="h-title">' + esc(st.greeting || ("Ready" + (b.profile.userName ? ", " + b.profile.userName : "") + ".")) + '</h1>',
      '</section>',
      calamityHtml, decHtml,
      '<section class="card stack">',
      '  <div class="seg-bar grid-4">' + [["flow", "Flow"], ["notes", "Notes"], ["calendar", "Calendar"], ["journal", "Journal"]].map(([k, lbl]) => '<button type="button" class="seg-btn ' + (st.todayTab === k ? "active" : "") + '" data-today-tab="' + k + '">' + lbl + '</button>').join("") + '</div>',
      '  <div class="stack" style="gap:8px;">' + wsHtml + '</div>',
      '</section>',
      '<section class="card-sm flex items-center justify-between gap-2">',
      '  <div class="flex items-center gap-2" style="min-width:0;"><div style="width:34px;height:34px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;"><svg class="ic ic-sm" viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div><div><div class="s-title">Media Controls</div><div class="sub-txt" style="font-size:10.5px;">Spotify / YouTube Music</div></div></div>',
      '  <div class="flex gap-1"><button type="button" data-med="previous" class="btn btn-icon btn-sm" aria-label="Previous"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="18 19 8 12 18 5 18 19"/><line x1="6" y1="19" x2="6" y2="5"/></svg></button><button type="button" data-med="play_pause" class="btn btn-icon btn-primary" aria-label="Play Pause"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="7 5 19 12 7 19 7 5"/></svg></button><button type="button" data-med="next" class="btn btn-icon btn-sm" aria-label="Next"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="6 5 16 12 6 19 6 5"/><line x1="18" y1="5" x2="18" y2="19"/></svg></button></div>',
      '</section>',
      resHtml
    ].join("");
  }

  function renderCore(b) {
    const nodes = (b.memory_core && b.memory_core.nodes) || [];
    const sharedCnt = nodes.filter((n) => n.scope === "shared").length;
    const body = st.coreTab === "graph" ? [
      '<div class="card stack">',
      '  <div style="position:relative;height:210px;border-radius:16px;background:#07070B;border:1px solid var(--border-sub);overflow:hidden;">',
      '    <canvas id="jarvis-canvas" style="width:100%;height:100%;display:block;"></canvas>',
      '    <div class="mono" style="position:absolute;top:10px;left:12px;font-size:10px;color:#C4B5FD;">JARVIS CORE • ' + nodes.length + ' NODES</div>',
      '    <button id="btn-dream-sync" type="button" class="btn btn-sm btn-primary" style="position:absolute;bottom:10px;right:10px;">Dream Sync</button>',
      '  </div>',
      '  <form id="mem-add-form" class="flex gap-15"><input id="mem-add-inp" class="inp inp-sm flex-1" placeholder="Add memory to Core..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">+ Add</button></form>',
      nodes.length ? nodes.slice(0, 25).map((n) => '<button type="button" data-open-node="' + esc(n.id) + '" class="row-item w-full" style="text-align:left;"><div class="flex-1"><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(n.value) + '</div><div class="mono text-mut" style="font-size:10px;">' + esc((n.category || "").toUpperCase()) + ' • ' + esc(n.key || "") + '</div></div><span class="pill ' + (n.scope === "shared" ? "pill-ok" : "") + '">' + esc(n.scope || "personal") + '</span></button>').join("") : '<p class="sub-txt">No memories yet. Chat with Cali or add one above.</p>',
      '</div>'
    ].join("") : [
      '<div class="card stack">',
      '  <div class="flex justify-between items-center"><div><div class="s-title">cali.dev Agency Bridge</div><div class="mono text-sec" style="font-size:10px;">com.cali.companion.memorybridge</div></div><span class="pill pill-ok">' + sharedCnt + ' Shared</span></div>',
      '  <p class="sub-txt">Private Journal &amp; Personal nodes stay isolated. Only nodes toggled Shared are visible to your cali.dev Agency app.</p>',
      '  <div class="grid-2"><button id="btn-br-sync" type="button" class="btn btn-sm">Sync Provider</button><button id="btn-br-pull" type="button" class="btn btn-sm btn-soft">Pull Agency Updates</button></div>',
      '  <div class="flex gap-15"><input id="br-exp-pass" type="password" class="inp inp-sm flex-1" placeholder="Passphrase for shared export" /><button id="btn-br-exp" type="button" class="btn btn-sm btn-primary shrink-0">Export</button></div>',
      '  <label class="flex items-center gap-15 sub-txt"><input id="br-inc-keys" type="checkbox" /><span>Include API Keys in cali-shared-brain.enc.json (opt-in)</span></label>',
      nodes.map((n) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;" class="truncate">' + esc(n.value) + '</div><div class="mono text-mut" style="font-size:10px;">' + esc(n.category || "") + '</div></div><button type="button" data-tog-scope="' + esc(n.id) + '" class="btn btn-sm ' + (n.scope === "shared" ? "btn-ok" : "") + '">' + (n.scope === "shared" ? "Shared" : "Personal") + '</button></div>').join(""),
      '</div>'
    ].join("");
    return '<div class="seg-bar grid-2"><button type="button" class="seg-btn ' + (st.coreTab === "graph" ? "active" : "") + '" data-core-tab="graph">Memory Core</button><button type="button" class="seg-btn ' + (st.coreTab === "bridge" ? "active" : "") + '" data-core-tab="bridge">Agency Bridge</button></div>' + body;
  }

  function renderStudio(b) {
    const arts = b.workspace.artifacts || [], jobs = b.workspace.research_jobs || [], skills = b.workspace.skills || [];
    let body = "";
    if (st.studioTab === "artifacts") {
      body = '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">Quick Build (8192t Studio Coder)</span><span class="mono text-acc" style="font-size:10px;">' + (st.cvSkill ? "@" + esc(st.cvSkill) : "Auto") + '</span></div><form id="st-build-form" class="flex gap-15"><input id="st-build-inp" class="inp inp-sm flex-1" placeholder="Describe an interactive HTML app, chart, or tool..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Build</button></form></div>';
      body += arts.length ? arts.map((a) => '<button type="button" data-open-art="' + esc(a.id) + '" class="row-item w-full" style="text-align:left;"><div class="pill mono shrink-0" style="text-transform:uppercase;">' + esc(a.format || "md") + '</div><div class="flex-1"><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(a.title) + '</div><div class="sub-txt">' + new Date(a.updated_at || Date.now()).toLocaleDateString() + '</div></div><span class="btn btn-sm btn-soft">Canvas</span></button>').join("") : '<div class="card"><p class="sub-txt">No artifacts yet. Build one above or ask Cali in Chat.</p></div>';
    } else if (st.studioTab === "research") {
      body = '<div class="card stack"><div class="s-title">demolab Multi-Key Deep Research</div><form id="res-start-form" class="flex gap-15"><input id="res-topic-inp" class="inp inp-sm flex-1" placeholder="Research topic (parallel K0–K4 + citations)..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Start</button></form></div>';
      body += jobs.length ? jobs.map((j) => {
        const done = (j.sub_questions || []).filter((q) => q.done).length, tot = (j.sub_questions || []).length;
        return '<div class="card stack" style="gap:8px;"><div class="flex justify-between items-center gap-2"><div class="s-title truncate">' + esc(j.topic) + '</div><span class="pill ' + (j.status === "COMPLETED" ? "pill-ok" : "pill-warn") + '">' + esc(j.status) + '</span></div><div class="sub-txt">' + (tot ? ("Sub-questions verified: " + done + "/" + tot) : "Planning...") + (j.summary ? (" — " + esc(j.summary)) : "") + '</div><div class="flex gap-15 wrap">' + (j.artifact_id ? '<button type="button" class="btn btn-sm btn-primary" data-open-art="' + esc(j.artifact_id) + '">Open in Canvas</button>' : "") + (j.status !== "COMPLETED" && j.status !== "CANCELED" ? '<button type="button" class="btn btn-sm btn-soft" data-res-resume="' + esc(j.id) + '">Resume Now</button><button type="button" class="btn btn-sm btn-danger" data-res-cancel="' + esc(j.id) + '">Cancel</button>' : "") + '</div></div>';
      }).join("") : '<div class="card"><p class="sub-txt">Start a Deep Research job above. Paused checkpoints auto-wake via WorkManager.</p></div>';
    } else {
      const subTabs = '<div class="seg-bar grid-3"><button type="button" class="seg-btn ' + (st.skillsTab === "installed" ? "active" : "") + '" data-sk-tab="installed">Installed (' + skills.length + ')</button><button type="button" class="seg-btn ' + (st.skillsTab === "github" ? "active" : "") + '" data-sk-tab="github">Agency GitHub</button><button type="button" class="seg-btn ' + (st.skillsTab === "custom" ? "active" : "") + '" data-sk-tab="custom">Custom URL</button></div>';
      if (st.skillsTab === "installed") {
        body = subTabs + '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">agency-agents Skills</span><button id="btn-sk-starter" type="button" class="btn btn-sm btn-primary">Starter Pack (4)</button></div>' + (skills.length ? skills.map((sk) => '<div class="row-item"><div class="flex-1"><div style="font-size:13px;font-weight:600;">' + esc(sk.name) + '</div><div class="mono text-mut" style="font-size:10px;">@' + esc(sk.slug) + ' • ' + esc(sk.division) + '</div></div><button type="button" class="btn btn-sm btn-danger" data-sk-rm="' + esc(sk.slug) + '">Remove</button></div>').join("") : '<p class="sub-txt">Zero tokens used in normal chat. Tap Starter Pack to install Frontend, UI Designer, UX Architect &amp; Reality Checker.</p>') + '</div>';
      } else if (st.skillsTab === "github") {
        const divs = ["engineering", "design", "testing", "product", "specialized"];
        body = subTabs + '<div class="card stack"><div class="flex wrap gap-15">' + divs.map((d) => '<button type="button" class="btn btn-sm ' + (st.ghDiv === d ? "btn-primary" : "") + '" data-gh-div="' + d + '">' + d + '</button>').join("") + '</div>' + (st.ghLoading ? '<p class="sub-txt">Fetching from msitarzewski/agency-agents...</p>' : st.ghItems.map((it) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;" class="truncate">' + esc(it.name) + '</div><div class="mono text-mut" style="font-size:10px;">@' + esc(it.slug) + '</div></div><button type="button" class="btn btn-sm btn-primary" data-gh-inst="' + esc(it.downloadUrl) + '" data-gh-name="' + esc(it.name) + '">Install</button></div>').join("")) + '</div>';
      } else {
        body = subTabs + '<div class="card stack"><div class="s-title">Import Custom SKILL.md</div><input id="sk-url-inp" class="inp inp-sm" placeholder="https://github.com/user/repo/blob/main/SKILL.md" /><button id="btn-sk-url-go" type="button" class="btn btn-sm btn-primary w-full">Fetch &amp; Install</button><label class="btn btn-sm w-full">Upload Local .md File<input id="sk-file-inp" type="file" accept=".md,.txt" class="hidden" /></label></div>';
      }
    }
    return '<div class="seg-bar grid-3"><button type="button" class="seg-btn ' + (st.studioTab === "artifacts" ? "active" : "") + '" data-studio-tab="artifacts">Artifacts</button><button type="button" class="seg-btn ' + (st.studioTab === "research" ? "active" : "") + '" data-studio-tab="research">Research</button><button type="button" class="seg-btn ' + (st.studioTab === "skills" ? "active" : "") + '" data-studio-tab="skills">Skills</button></div>' + body;
  }

  function renderSystem(b) {
    let body = "";
    if (st.systemTab === "lan") {
      const saved = b.workspace.lanDevices || [], live = st.lanDevices || [];
      const merged = [...saved];
      live.forEach((d) => { if (!merged.some((x) => x.ip === d.ip)) merged.push(d); });
      body = '<div class="card stack"><div class="flex justify-between items-center"><div><div class="s-title">Interactive LAN Hub</div><div class="mono text-sec" style="font-size:10.5px;">' + esc((st.lanWifi && st.lanWifi.ssid) ? (st.lanWifi.ssid + " • " + (st.lanWifi.ip || "")) : "Tap Scan to discover LAN devices") + '</div></div><button id="btn-lan-scan" type="button" class="btn btn-sm btn-primary">' + (st.lanScanning ? "Scanning..." : "Scan") + '</button></div>' + (merged.length ? merged.map((d) => '<button type="button" data-open-lan="' + esc(d.ip) + '" class="row-item w-full" style="text-align:left;"><div class="flex-1"><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(d.name || d.ip) + '</div><div class="mono text-sec" style="font-size:10.5px;">' + esc(d.ip) + (d.service ? " • " + esc(d.service) : "") + '</div></div><span class="btn btn-sm btn-soft">Control</span></button>').join("") : '<p class="sub-txt">Tap Scan to discover PCs, TVs, routers, and smart-home endpoints. Tap any device to control it.</p>') + '</div>';
    } else if (st.systemTab === "auto") {
      const flows = b.workspace.flows || [], watchers = b.workspace.watchers || [];
      body = [
        '<div class="card stack"><div class="s-title">Cali Flows (0 LLM Tokens)</div>',
        '  <input id="fl-name" class="inp inp-sm" placeholder="Flow name (e.g. Home Arrival)" />',
        '  <div class="grid-2"><select id="fl-trig" class="inp inp-sm"><option value="wifi_ssid">Wi-Fi SSID</option><option value="battery_below">Battery Below %</option><option value="geofence">GPS Geofence</option><option value="nfc_tag">NFC Tag</option><option value="manual">Manual</option></select><input id="fl-tval" class="inp inp-sm" placeholder="Value / lat,lon,200" /></div>',
        '  <div class="grid-2"><select id="fl-act" class="inp inp-sm"><option value="stealth_quiet">Stealth &amp; Quiet</option><option value="wake_lan">Wake-on-LAN (MAC)</option><option value="open_voice">Live Voice</option><option value="open_sight">Cali Sight</option><option value="media_play_pause">Media Play/Pause</option><option value="set_alarm">Set Alarm (HH:MM)</option></select><input id="fl-aval" class="inp inp-sm" placeholder="MAC / 07:00" /></div>',
        '  <div class="grid-2"><button id="btn-fl-gps" type="button" class="btn btn-sm">Fill Current GPS</button><button id="btn-fl-add" type="button" class="btn btn-sm btn-primary">+ Add Flow</button></div>',
        flows.map((f) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;" class="truncate">' + esc(f.name) + '</div><div class="mono text-mut" style="font-size:10px;">' + esc(f.triggerType) + " -> " + esc(f.actionType) + '</div></div><div class="flex gap-1"><button type="button" data-fl-run="' + esc(f.id) + '" class="btn btn-sm btn-soft">Run</button><button type="button" data-fl-tog="' + esc(f.id) + '" class="btn btn-sm ' + (f.enabled ? "btn-primary" : "") + '">' + (f.enabled ? "On" : "Off") + '</button></div></div>').join(""),
        '</div>',
        '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">Web Watchers (WorkManager)</span><label class="flex items-center gap-1 sub-txt"><input id="wbg-en" type="checkbox" ' + (b.workspace.watcherBgEnabled ? "checked" : "") + ' /><span>Auto-Poll</span></label></div>',
        '  <div class="flex gap-15"><input id="w-url" class="inp inp-sm flex-1" placeholder="https://example.com/page" /><button id="btn-w-add" type="button" class="btn btn-sm btn-primary shrink-0">+ Watch</button></div>',
        watchers.map((w) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;" class="truncate">' + esc(w.name) + '</div><div class="sub-txt truncate">' + esc(w.lastDiffSummary) + '</div></div><div class="flex gap-1"><button type="button" data-w-chk="' + esc(w.id) + '" class="btn btn-sm ' + (w.changed ? "btn-primary" : "") + '">Check</button><button type="button" data-w-del="' + esc(w.id) + '" class="btn btn-sm btn-danger">&times;</button></div></div>').join(""),
        '</div>',
        '<div class="card stack"><div class="s-title">On-Device Contacts &amp; Quick Alarm</div><div class="flex gap-15"><input id="cnt-q" class="inp inp-sm flex-1" placeholder="Search Android contacts..." /><button id="btn-cnt-go" type="button" class="btn btn-sm btn-soft">Find</button><button id="btn-quick-alarm" type="button" class="btn btn-sm">7:00 Alarm</button></div>' + st.contacts.map((c) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;">' + esc(c.name) + '</div><div class="mono sub-txt">' + esc(c.phone) + '</div></div><div class="flex gap-1"><button type="button" class="btn btn-sm btn-soft" data-dial="' + esc(c.phone) + '">Call</button><button type="button" class="btn btn-sm" data-sms="' + esc(c.phone) + '">SMS</button></div></div>').join("") + '</div>'
      ].join("");
    } else if (st.systemTab === "brain") {
      const kh = window.CaliBrain.getKeyHealthSnapshot(b), mod = b.profile.models || {}, ep = b.keys.emergencyProvider || {}, loc = b.keys.localLlm || {};
      const chatOpts = (mod.availableChat || []).map((m) => m.id);
      const voiceOpts = (mod.availableVoice || []).map((m) => m.id);
      const mkOpts = (list, cur, allowAuto) => (allowAuto ? '<option value="">Auto (Best detected)</option>' : "") + Array.from(new Set([cur, ...list].filter(Boolean))).map((id) => '<option value="' + esc(id) + '" ' + (id === cur ? "selected" : "") + '>' + esc(id) + '</option>').join("");
      body = [
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><span class="s-title">AI API Keys (K0 + K1–K4 Pool)</span><button id="btn-key-vis" type="button" class="btn btn-sm">' + (st.showKeys ? "Hide" : "Show") + '</button></div>',
        '  <div class="flex wrap gap-1">' + (kh.length ? kh.map((k) => '<span class="pill mono ' + (k.cooldownSec > 0 ? "pill-warn" : "pill-ok") + '">' + esc(k.slot) + ": " + esc(k.status) + " (" + k.rpm + "/m)</span>").join("") : '<span class="sub-txt">Add K0 below to activate AI</span>') + '</div>',
        '  <div class="flex gap-15"><input id="inp-k0" type="' + (st.showKeys ? "text" : "password") + '" class="inp inp-sm mono flex-1" value="' + esc(b.keys.K0 || "") + '" placeholder="Primary Gemini Key K0 (AIza...)" /><button id="btn-save-k0" type="button" class="btn btn-sm btn-primary shrink-0">Save</button></div>',
        (b.keys.pool || []).map((wk, idx) => '<div class="row-item"><span class="mono truncate" style="font-size:11.5px;">K' + (idx + 1) + ": " + esc(maskKey(wk)) + '</span><button type="button" class="btn btn-sm btn-danger" data-rm-wk="' + idx + '">Remove</button></div>').join(""),
        '  <div class="flex gap-15"><input id="inp-new-wk" type="password" class="inp inp-sm mono flex-1" placeholder="Add Worker Key K' + ((b.keys.pool || []).length + 1) + '..." /><button id="btn-add-wk" type="button" class="btn btn-sm shrink-0">+ Add</button></div>',
        '</div>',
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><span class="s-title">Dynamic Model Selectors</span><div class="flex gap-1"><button id="btn-det-free" type="button" class="btn btn-sm btn-primary">Detect Free</button><button id="btn-det-all" type="button" class="btn btn-sm">All</button></div></div>',
        '  <label class="stack" style="gap:3px;"><span class="sub-txt">Chat Primary</span><select id="sel-chat-p" class="inp inp-sm mono">' + mkOpts(chatOpts, mod.chatPrimary, false) + '</select></label>',
        '  <label class="stack" style="gap:3px;"><span class="sub-txt">Chat Secondary (Failover)</span><select id="sel-chat-s" class="inp inp-sm mono">' + mkOpts(chatOpts, mod.chatSecondary, true) + '</select></label>',
        '  <label class="stack" style="gap:3px;"><span class="sub-txt">Studio Coder (8192t HTML/UI)</span><select id="sel-coder-p" class="inp inp-sm mono">' + mkOpts(chatOpts, mod.coderPrimary, true) + '</select></label>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="chk-2pass" type="checkbox" ' + (mod.coderTwoPass !== false ? "checked" : "") + ' /><span>Auto 2-Pass Builder -&gt; Reality Checker Polish</span></label>',
        '  <label class="stack" style="gap:3px;"><span class="sub-txt">Live Voice &amp; Cali Sight</span><select id="sel-voice-p" class="inp inp-sm mono">' + mkOpts(voiceOpts, mod.voicePrimary, false) + '</select></label>',
        '</div>',
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><span class="s-title">Emergency Provider (Groq / OpenRouter)</span><label class="flex items-center gap-1 sub-txt"><input id="ep-en" type="checkbox" ' + (ep.enabled ? "checked" : "") + ' /><span>Active</span></label></div>',
        '  <input id="ep-url" class="inp inp-sm mono" value="' + esc(ep.baseUrl || "") + '" placeholder="https://api.groq.com/openai/v1" />',
        '  <div class="grid-2"><input id="ep-key" type="' + (st.showKeys ? "text" : "password") + '" class="inp inp-sm mono" value="' + esc(ep.apiKey || "") + '" placeholder="Backup Key" /><input id="ep-mod" class="inp inp-sm mono" value="' + esc(ep.model || "") + '" placeholder="Model ID" /></div>',
        '  <div class="flex justify-between items-center" style="padding-top:8px;border-top:1px solid var(--border-sub);"><span class="s-title">Local / LAN .gguf LLM</span><label class="flex items-center gap-1 sub-txt"><input id="loc-en" type="checkbox" ' + (loc.enabled ? "checked" : "") + ' /><span>Enabled</span></label></div>',
        '  <div class="grid-2"><input id="loc-url" class="inp inp-sm mono" value="' + esc(loc.baseUrl || "") + '" placeholder="http://127.0.0.1:8080/v1" /><input id="loc-mod" class="inp inp-sm mono" value="' + esc(loc.model || "") + '" placeholder="local-gguf" /></div>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="loc-pref" type="checkbox" ' + (loc.preferOffline ? "checked" : "") + ' /><span>Prefer Local .gguf First (Even When Online)</span></label>',
        '  <div class="grid-2"><button id="btn-save-prov" type="button" class="btn btn-sm btn-primary">Seal Providers</button><button id="btn-test-loc" type="button" class="btn btn-sm">Test Local LLM</button></div>',
        '</div>'
      ].join("");
    } else {
      const p = b.profile.prefs || {}, shield = p.privacyShieldMode || "off";
      body = [
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><div><div class="s-title">Encrypted Vault (AES-256-GCM)</div><div class="mono text-sec" style="font-size:10px;">Documents/Cali/cali-vault.enc.json</div></div><span class="pill pill-ok">Sealed</span></div>',
        '  <div class="grid-2"><label class="btn btn-primary" style="height:40px;">Import Vault<input id="inp-v-import" type="file" accept=".json" class="hidden" /></label><button id="btn-v-export" type="button" class="btn" style="height:40px;">Export Vault</button></div>',
        '  <div class="grid-2"><label class="btn btn-sm">Inspect Backup Diff<input id="inp-v-diff" type="file" accept=".json" class="hidden" /></label><button id="btn-v-rot" type="button" class="btn btn-sm">Rotate Passphrase</button></div>',
        '</div>',
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><div><div class="s-title">Biometric Unlock</div><div class="sub-txt">AndroidKeyStore Fingerprint / Face ID</div></div><button id="btn-v-bio" type="button" class="btn btn-sm ' + (p.biometricEnabled ? "btn-primary" : "") + '">' + (p.biometricEnabled ? "Enabled" : "Enable") + '</button></div>',
        '  <div class="stack" style="padding-top:8px;border-top:1px solid var(--border-sub);gap:6px;"><div class="flex justify-between items-center"><span class="s-title">Screenshot Privacy Shield</span><span class="mono text-acc" style="font-size:10.5px;text-transform:uppercase;">' + esc(shield) + '</span></div><div class="seg-bar grid-3">' + ["off", "sensitive", "always"].map((m) => '<button type="button" class="seg-btn ' + (shield === m ? "active" : "") + '" data-sh="' + m + '">' + m + '</button>').join("") + '</div></div>',
        '  <div class="grid-2" style="padding-top:6px;"><button id="btn-v-lock" type="button" class="btn btn-sm btn-danger">Lock Vault</button><button id="btn-v-onboard" type="button" class="btn btn-sm btn-soft">Onboarding</button></div>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">Theme Surface (Default: Stenn Violet)</div>',
        '  <div class="seg-bar grid-4">' + [["stenn", "Stenn"], ["nocturne", "Nocturne"], ["monolith", "Monolith"], ["alabaster", "Light"]].map(([k, lbl]) => '<button type="button" class="seg-btn ' + ((p.theme || "stenn") === k ? "active" : "") + '" data-th="' + k + '">' + lbl + '</button>').join("") + '</div>',
        '  <div class="flex justify-between items-center" style="padding-top:8px;border-top:1px solid var(--border-sub);"><span class="mono sub-txt">Overlay: ' + (st.ov.overlayGranted ? "Granted" : "Setup") + '</span><button id="btn-perm-ov" type="button" class="btn btn-sm">Display Over Apps</button></div>',
        '  <div class="flex justify-between items-center"><span class="mono sub-txt">cali.dev • v0.13.1</span><button id="btn-upd-chk" type="button" class="btn btn-sm btn-soft">Check Updates</button></div>',
        '</div>'
      ].join("");
    }
    return '<div class="seg-bar grid-4"><button type="button" class="seg-btn ' + (st.systemTab === "lan" ? "active" : "") + '" data-sys-tab="lan">LAN</button><button type="button" class="seg-btn ' + (st.systemTab === "auto" ? "active" : "") + '" data-sys-tab="auto">Auto</button><button type="button" class="seg-btn ' + (st.systemTab === "brain" ? "active" : "") + '" data-sys-tab="brain">Brain</button><button type="button" class="seg-btn ' + (st.systemTab === "vault" ? "active" : "") + '" data-sys-tab="vault">Vault</button></div>' + body;
  }

  // =========================================================================
  // 4. MASTER RENDER & EVENT WIRING
  // =========================================================================
  function render() {
    renderAuth();
    const b = window.CaliVault.getBrain(); if (!b) return;
    document.body.setAttribute("data-theme", (b.profile.prefs && b.profile.prefs.theme) || "stenn");
    $("lbl-privacy").textContent = st.privacy === "private" ? "Private" : "Shared";
    $("qr-orb").classList.toggle("on", Boolean(st.ov && st.ov.orbRunning));
    $("qr-orb-lbl").textContent = (st.ov && st.ov.orbRunning) ? "Orb On" : "Orb";
    $("qr-hud").classList.toggle("on", Boolean(st.hudWakeLock));
    document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.getAttribute("data-pillar") === st.pillar));

    if (coreRaf) { cancelAnimationFrame(coreRaf); coreRaf = null; }
    const vp = $("main-viewport");
    if (st.pillar === "today") vp.innerHTML = renderToday(b);
    else if (st.pillar === "core") vp.innerHTML = renderCore(b);
    else if (st.pillar === "studio") vp.innerHTML = renderStudio(b);
    else vp.innerHTML = renderSystem(b);

    bindViewportEvents(b);
    syncScreenSecurity();
    if (st.pillar === "core" && st.coreTab === "graph" && !document.hidden) startJarvisCanvas(b);
    if (st.chatOpen) renderChatFeed();
    if (st.historyOpen) renderHistory();
    if (st.cvOpen) renderCanvasStage();
  }

  function bindViewportEvents(b) {
    const vp = $("main-viewport");
    vp.querySelectorAll("[data-today-tab]").forEach((x) => x.addEventListener("click", () => { st.todayTab = x.getAttribute("data-today-tab"); render(); }));
    vp.querySelectorAll("[data-core-tab]").forEach((x) => x.addEventListener("click", () => { st.coreTab = x.getAttribute("data-core-tab"); render(); }));
    vp.querySelectorAll("[data-studio-tab]").forEach((x) => x.addEventListener("click", () => { st.studioTab = x.getAttribute("data-studio-tab"); render(); }));
    vp.querySelectorAll("[data-sys-tab]").forEach((x) => x.addEventListener("click", () => { st.systemTab = x.getAttribute("data-sys-tab"); render(); }));

    // Today handlers
    if ($("ws-add-form")) $("ws-add-form").addEventListener("submit", async (e) => {
      e.preventDefault(); const txt = ($("ws-add-inp").value || "").trim(); if (!txt) return;
      b.workspace.tasks.unshift({ id: "tsk_" + Date.now(), kind: st.todayTab === "notes" ? "note" : "reminder", text: txt, due_at: null, done: false, created_at: new Date().toISOString() });
      await window.CaliVault.seal(); await window.CaliBrain.syncHomeWidget(b); render();
    });
    if ($("btn-clear-done")) $("btn-clear-done").addEventListener("click", async () => {
      b.workspace.tasks = b.workspace.tasks.filter((t) => !t.done || (st.todayTab === "notes" ? t.kind !== "note" : t.kind === "note"));
      await window.CaliVault.seal(); render();
    });
    vp.querySelectorAll("[data-tog-t]").forEach((x) => x.addEventListener("click", async () => { const t = b.workspace.tasks.find((i) => i.id === x.getAttribute("data-tog-t")); if (t) { t.done = !t.done; await window.CaliVault.seal(); render(); } }));
    vp.querySelectorAll("[data-del-t]").forEach((x) => x.addEventListener("click", async () => { b.workspace.tasks = b.workspace.tasks.filter((i) => i.id !== x.getAttribute("data-del-t")); await window.CaliVault.seal(); render(); }));
    if ($("btn-cal-sync")) $("btn-cal-sync").addEventListener("click", async () => { const r = await window.CaliBrain.getCalendarEvents(7, true); if (r && r.ok) { st.calEvents = r.events || []; toast("Loaded " + st.calEvents.length + " event(s)"); render(); } else toast("Grant Calendar permission to sync"); });
    if ($("btn-cal-add")) $("btn-cal-add").addEventListener("click", () => window.CaliBrain.addCalendarEvent({ title: "Cali Event" }));
    if ($("jrn-add-form")) $("jrn-add-form").addEventListener("submit", async (e) => {
      e.preventDefault(); const txt = ($("jrn-add-inp").value || "").trim(); if (!txt) return;
      b.workspace.journal_entries.unshift({ id: "jrn_" + Date.now(), timestamp: new Date().toISOString(), title: txt.slice(0, 32), raw_text: txt, mood: "Private" });
      await window.CaliVault.seal(); render(); toast("Reflection sealed");
    });
    if ($("btn-calam-tog")) $("btn-calam-tog").addEventListener("click", () => { st.calamityOpen = !st.calamityOpen; render(); });
    if ($("btn-dec-ok")) $("btn-dec-ok").addEventListener("click", async () => { const d = b.workspace.pending_decisions.shift(); if (d && d.capability === "update_memory" && d.params) window.CaliBrain.upsertMemoryInBrain(b, { key: d.params.key, value: d.params.after_value, details: d.params.details, category: d.params.category }); else if (d && d.capability === "delete_memory" && d.params) b.memory_core.nodes = b.memory_core.nodes.filter((n) => n.key !== d.params.key); await window.CaliVault.seal(); toast("Decision approved"); render(); });
    if ($("btn-dec-no")) $("btn-dec-no").addEventListener("click", async () => { b.workspace.pending_decisions.shift(); await window.CaliVault.seal(); render(); });
    if ($("btn-jump-res")) $("btn-jump-res").addEventListener("click", () => { st.pillar = "studio"; st.studioTab = "research"; render(); });
    vp.querySelectorAll("[data-med]").forEach((x) => x.addEventListener("click", () => window.CaliBrain.controlMediaNative(x.getAttribute("data-med"))));
    vp.querySelectorAll("[data-dial]").forEach((x) => x.addEventListener("click", () => window.CaliBrain.dialContactNative(x.getAttribute("data-dial"))));
    vp.querySelectorAll("[data-sms]").forEach((x) => x.addEventListener("click", () => window.CaliBrain.draftSmsNative(x.getAttribute("data-sms"), "")));

    // Core handlers
    if ($("btn-dream-sync")) $("btn-dream-sync").addEventListener("click", async () => { toast("Running Dream Consolidation..."); try { const r = await window.CaliBrain.runDreamConsolidation(); toast("Dream: " + r.mergedDupes + " merged, " + r.newLinks + " links, " + r.embeddedCount + " vectors"); render(); } catch (e) { toast(e.message); } });
    if ($("mem-add-form")) $("mem-add-form").addEventListener("submit", async (e) => { e.preventDefault(); const v = ($("mem-add-inp").value || "").trim(); if (!v) return; window.CaliBrain.upsertMemoryInBrain(b, { value: v, category: "preferences" }); await window.CaliVault.seal(); render(); toast("Saved to Memory Core"); });
    vp.querySelectorAll("[data-open-node]").forEach((x) => x.addEventListener("click", () => openNodeDetail(x.getAttribute("data-open-node"))));
    if ($("btn-br-sync")) $("btn-br-sync").addEventListener("click", async () => { const r = await window.CaliVault.syncSharedMemoryBridge(); toast(r && r.ok ? "Signature ContentProvider synced" : "Synced locally"); });
    if ($("btn-br-pull")) $("btn-br-pull").addEventListener("click", async () => { const r = await window.CaliBrain.consumeAgencyMemoryUpdates(); toast(r.count > 0 ? ("Merged " + r.count + " Agency update(s)") : "No pending Agency updates"); render(); });
    if ($("btn-br-exp")) $("btn-br-exp").addEventListener("click", async () => { try { const r = await window.CaliVault.exportSharedBrainAndShare($("br-exp-pass").value, $("br-inc-keys").checked); $("br-exp-pass").value = ""; toast("Exported " + r.sharedNodes + " shared nodes"); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-tog-scope]").forEach((x) => x.addEventListener("click", async () => { const n = b.memory_core.nodes.find((i) => i.id === x.getAttribute("data-tog-scope")); if (n) { n.scope = n.scope === "shared" ? "personal" : "shared"; await window.CaliVault.seal(); render(); } }));

    // Studio handlers
    if ($("st-build-form")) $("st-build-form").addEventListener("submit", async (e) => { e.preventDefault(); const spec = ($("st-build-inp").value || "").trim(); if (!spec) return; toast("Studio Coder (8192t) building..."); try { const r = await window.CaliBrain.generateStudioArtifact({ spec, format: "html", skillSlug: st.cvSkill || spec }); openCanvas(r.artifact.id); toast("Built with " + r.model); } catch (err) { toast(err.message); } });
    vp.querySelectorAll("[data-open-art]").forEach((x) => x.addEventListener("click", () => openCanvas(x.getAttribute("data-open-art"))));
    if ($("res-start-form")) $("res-start-form").addEventListener("submit", async (e) => { e.preventDefault(); const t = ($("res-topic-inp").value || "").trim(); if (!t) return; try { await window.CaliBrain.startDeepResearch(t); toast("Deep Research launched"); render(); } catch (err) { toast(err.message); } });
    vp.querySelectorAll("[data-res-resume]").forEach((x) => x.addEventListener("click", () => { window.CaliBrain.runDeepResearchJob(x.getAttribute("data-res-resume")); toast("Resuming research..."); }));
    vp.querySelectorAll("[data-res-cancel]").forEach((x) => x.addEventListener("click", async () => { const j = (b.workspace.research_jobs || []).find((i) => i.id === x.getAttribute("data-res-cancel")); if (j) { j.status = "CANCELED"; await window.CaliVault.seal(); render(); } }));
    vp.querySelectorAll("[data-sk-tab]").forEach((x) => x.addEventListener("click", () => { st.skillsTab = x.getAttribute("data-sk-tab"); if (st.skillsTab === "github" && !st.ghItems.length) loadGithubCatalog(); else render(); }));
    if ($("btn-sk-starter")) $("btn-sk-starter").addEventListener("click", async () => { toast("Installing 4 Starter Skills..."); try { const r = await window.CaliBrain.installAgencyStarterPack(); toast("Installed " + r.length + " skills"); render(); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-sk-rm]").forEach((x) => x.addEventListener("click", async () => { b.workspace.skills = b.workspace.skills.filter((i) => i.slug !== x.getAttribute("data-sk-rm")); await window.CaliVault.seal(); render(); }));
    vp.querySelectorAll("[data-gh-div]").forEach((x) => x.addEventListener("click", () => { st.ghDiv = x.getAttribute("data-gh-div"); loadGithubCatalog(); }));
    vp.querySelectorAll("[data-gh-inst]").forEach((x) => x.addEventListener("click", async () => { x.textContent = "..."; try { const sk = await window.CaliBrain.installSkillFromUrl(x.getAttribute("data-gh-inst"), { name: x.getAttribute("data-gh-name"), division: st.ghDiv }); x.textContent = "Saved"; toast("Installed @" + sk.slug); } catch (e) { x.textContent = "Retry"; toast(e.message); } }));
    if ($("btn-sk-url-go")) $("btn-sk-url-go").addEventListener("click", async () => { try { const sk = await window.CaliBrain.installSkillFromUrl($("sk-url-inp").value); toast("Installed @" + sk.slug); st.skillsTab = "installed"; render(); } catch (e) { toast(e.message); } });
    if ($("sk-file-inp")) $("sk-file-inp").addEventListener("change", async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const sk = await window.CaliBrain.installSkillFromText(await f.text(), f.name); toast("Installed @" + sk.slug); st.skillsTab = "installed"; render(); });

    // System -> LAN, Auto, Brain, Vault handlers
    if ($("btn-lan-scan")) $("btn-lan-scan").addEventListener("click", async () => { st.lanScanning = true; render(); const r = await window.CaliBrain.getWifiAndLanInfo(true); st.lanWifi = r.wifi; st.lanDevices = r.devices || []; st.lanScanning = false; toast("Found " + st.lanDevices.length + " LAN device(s)"); render(); });
    vp.querySelectorAll("[data-open-lan]").forEach((x) => x.addEventListener("click", () => openLanDetail(x.getAttribute("data-open-lan"))));
    if ($("btn-fl-gps")) $("btn-fl-gps").addEventListener("click", () => { const loc = b.profile.location; if (loc && loc.lat) { $("fl-trig").value = "geofence"; $("fl-tval").value = loc.lat.toFixed(5) + "," + loc.lon.toFixed(5) + ",200"; toast("Filled current GPS (200m)"); } });
    if ($("btn-fl-add")) $("btn-fl-add").addEventListener("click", async () => { const name = ($("fl-name").value || "").trim(); if (!name) return toast("Enter flow name"); b.workspace.flows.unshift({ id: "fl_" + Date.now(), name, enabled: true, triggerType: $("fl-trig").value, triggerValue: $("fl-tval").value.trim(), actionType: $("fl-act").value, actionValue: $("fl-aval").value.trim(), lastRunAt: null }); await window.CaliVault.seal(); render(); toast("Flow added"); });
    vp.querySelectorAll("[data-fl-run]").forEach((x) => x.addEventListener("click", async () => { const r = await window.CaliBrain.runCaliFlow(x.getAttribute("data-fl-run")); toast(r.detail || r.error || "Ran"); }));
    vp.querySelectorAll("[data-fl-tog]").forEach((x) => x.addEventListener("click", async () => { const f = b.workspace.flows.find((i) => i.id === x.getAttribute("data-fl-tog")); if (f) { f.enabled = !f.enabled; await window.CaliVault.seal(); render(); } }));
    if ($("wbg-en")) $("wbg-en").addEventListener("change", async () => { b.workspace.watcherBgEnabled = $("wbg-en").checked; await window.CaliVault.seal(); await window.CaliBrain.syncWatchersToWorkManager(); toast(b.workspace.watcherBgEnabled ? "Background Watchers On" : "Paused"); });
    if ($("btn-w-add")) $("btn-w-add").addEventListener("click", async () => { try { await window.CaliBrain.addWebWatcher({ url: $("w-url").value }); render(); toast("Watcher added"); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-w-chk]").forEach((x) => x.addEventListener("click", async () => { toast("Checking diff..."); try { const w = await window.CaliBrain.checkWebWatcher(x.getAttribute("data-w-chk")); toast(w.changed ? "Change detected!" : "No change"); render(); } catch (e) { toast(e.message); } }));
    vp.querySelectorAll("[data-w-del]").forEach((x) => x.addEventListener("click", async () => { b.workspace.watchers = b.workspace.watchers.filter((i) => i.id !== x.getAttribute("data-w-del")); await window.CaliVault.seal(); await window.CaliBrain.syncWatchersToWorkManager(); render(); }));
    if ($("btn-cnt-go")) $("btn-cnt-go").addEventListener("click", async () => { const r = await window.CaliBrain.searchContactsNative($("cnt-q").value, true); if (r && r.ok) { st.contacts = r.contacts || []; render(); } else toast("Grant Contacts permission"); });
    if ($("btn-quick-alarm")) $("btn-quick-alarm").addEventListener("click", () => window.CaliBrain.setSystemAlarmNative(7, 0, "Cali Morning Alarm"));

    // Brain handlers
    if ($("btn-key-vis")) $("btn-key-vis").addEventListener("click", () => { st.showKeys = !st.showKeys; render(); });
    if ($("btn-save-k0")) $("btn-save-k0").addEventListener("click", async () => { b.keys.K0 = ($("inp-k0").value || "").trim(); await window.CaliVault.seal(); toast("K0 sealed in vault"); render(); });
    if ($("btn-add-wk")) $("btn-add-wk").addEventListener("click", async () => { const v = ($("inp-new-wk").value || "").trim(); if (!v) return; b.keys.pool.push(v); await window.CaliVault.seal(); toast("Worker key sealed"); render(); });
    vp.querySelectorAll("[data-rm-wk]").forEach((x) => x.addEventListener("click", async () => { b.keys.pool.splice(parseInt(x.getAttribute("data-rm-wk"), 10), 1); await window.CaliVault.seal(); render(); }));
    if ($("btn-det-free")) $("btn-det-free").addEventListener("click", async () => { toast("Detecting free Gemini models..."); try { await window.CaliBrain.fetchAvailableModels(b, { freeOnly: true, autoSelect: true }); toast("Models updated"); render(); } catch (e) { toast(e.message); } });
    if ($("btn-det-all")) $("btn-det-all").addEventListener("click", async () => { toast("Loading full Gemini catalog..."); try { await window.CaliBrain.fetchAvailableModels(b, { freeOnly: false, autoSelect: true }); toast("Catalog synced"); render(); } catch (e) { toast(e.message); } });
    const bindSel = (id, key) => { if ($(id)) $(id).addEventListener("change", async () => { b.profile.models[key] = $(id).value; await window.CaliVault.seal(); toast("Model saved"); }); };
    bindSel("sel-chat-p", "chatPrimary"); bindSel("sel-chat-s", "chatSecondary"); bindSel("sel-coder-p", "coderPrimary"); bindSel("sel-voice-p", "voicePrimary");
    if ($("chk-2pass")) $("chk-2pass").addEventListener("change", async () => { b.profile.models.coderTwoPass = $("chk-2pass").checked; st.cvTwoPass = b.profile.models.coderTwoPass; await window.CaliVault.seal(); });
    if ($("btn-save-prov")) $("btn-save-prov").addEventListener("click", async () => {
      b.keys.emergencyProvider = { enabled: $("ep-en").checked, name: "OpenAI-Compat", baseUrl: $("ep-url").value.trim(), apiKey: $("ep-key").value.trim(), model: $("ep-mod").value.trim() };
      b.keys.localLlm = { enabled: $("loc-en").checked, preferOffline: $("loc-pref").checked, baseUrl: $("loc-url").value.trim(), model: $("loc-mod").value.trim(), apiKey: "" };
      await window.CaliVault.seal(); toast("Providers sealed in vault");
    });
    if ($("btn-test-loc")) $("btn-test-loc").addEventListener("click", async () => { toast("Pinging Local .gguf..."); try { const r = await window.CaliBrain.testLocalLlmConnection(); toast("Connected: " + r.model); } catch (e) { toast(e.message); } });

    // Vault handlers
    if ($("inp-v-import")) $("inp-v-import").addEventListener("change", async (e) => { await handleVaultFilePick(e); window.CaliVault.lock(); render(); });
    if ($("btn-v-export")) $("btn-v-export").addEventListener("click", async () => { try { const r = await window.CaliVault.exportToDeviceAndShare(); toast("Exported to " + r.path); } catch (e) { toast(e.message); } });
    if ($("inp-v-diff")) $("inp-v-diff").addEventListener("change", async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; try { openVaultDiffDetail(JSON.parse(await f.text())); } catch { toast("Invalid JSON"); } e.target.value = ""; });
    if ($("btn-v-rot")) $("btn-v-rot").addEventListener("click", openRotatePassDetail);
    if ($("btn-v-bio")) $("btn-v-bio").addEventListener("click", async () => { try { if (b.profile.prefs.biometricEnabled) { await window.CaliVault.disableBiometricUnlock(); toast("Biometrics disabled"); } else { await window.CaliVault.enableBiometricUnlock(); toast("Biometric unlock enabled"); } render(); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-sh]").forEach((x) => x.addEventListener("click", async () => { await window.CaliVault.setPrivacyShieldMode(x.getAttribute("data-sh")); toast("Privacy Shield: " + x.getAttribute("data-sh")); render(); }));
    vp.querySelectorAll("[data-th]").forEach((x) => x.addEventListener("click", async () => { b.profile.prefs.theme = x.getAttribute("data-th"); await window.CaliVault.seal(); render(); }));
    if ($("btn-v-lock")) $("btn-v-lock").addEventListener("click", lockNow);
    if ($("btn-v-onboard")) $("btn-v-onboard").addEventListener("click", () => { st.authMode = "onboard"; st.obStep = 1; window.CaliVault.lock(); render(); });
    if ($("btn-perm-ov")) $("btn-perm-ov").addEventListener("click", () => window.CaliBrain.requestOverlayPermission());
    if ($("btn-upd-chk")) $("btn-upd-chk").addEventListener("click", async () => { toast("Checking GitHub Releases..."); try { const u = await window.CaliBrain.checkGithubReleaseUpdate("0.13.1"); if (u.hasUpdate) { toast("v" + u.latestVersion + " available — opening..."); window.CaliBrain.openUrlNative(u.releaseUrl); } else toast(u.note || "You are on the latest version"); } catch (e) { toast(e.message); } });
  }

  async function loadGithubCatalog() {
    st.ghLoading = true; render();
    try { st.ghItems = await window.CaliBrain.fetchAgencyAgentsCatalog(st.ghDiv); } catch (e) { toast(e.message); st.ghItems = []; }
    st.ghLoading = false; render();
  }

  // =========================================================================
  // 5. MULTI-THREAD ENCRYPTED CHAT + POP-UP SYNC + PROACTIVE SCREEN PEEK
  // =========================================================================
  function openChat() {
    st.chatOpen = true;
    $("overlay-chat").classList.remove("hidden");
    renderChatFeed();
  }
  function closeChat() {
    if (st.popupMode) { window.CaliBrain.closePopupIfActive(); return; }
    st.chatOpen = false;
    $("overlay-chat").classList.add("hidden");
    render();
  }

  function renderChatFeed() {
    const thread = window.CaliVault.getActiveChat(); if (!thread) return;
    $("chat-thread-title").textContent = thread.title || "Cali Chat";
    const feed = $("chat-feed");
    feed.innerHTML = thread.messages.length ? thread.messages.map((m) => {
      const imgHtml = m.image ? '<div class="peek-thumb-bar" style="margin-bottom:6px;"><img src="' + esc(m.image) + '" alt="Attachment" /><div class="sub-txt truncate">Attached image</div></div>' : (m.imagePruned ? '<div class="mono text-mut" style="font-size:10px;margin-bottom:4px;">[Image pruned to keep vault fast]</div>' : "");
      return '<div class="bubble ' + (m.role === "user" ? "bubble-user" : "bubble-cali") + '">' + imgHtml + esc(m.text) + (m.meta ? '<div class="bubble-meta">' + esc(m.meta) + '</div>' : "") + (m.isError ? '<div style="margin-top:6px;"><button type="button" class="btn btn-sm btn-soft" data-retry-last="1">Retry</button></div>' : "") + '</div>';
    }).join("") : '<div class="card" style="margin:auto 0;text-align:center;"><div class="s-title">Encrypted Thread Ready</div><p class="sub-txt" style="margin-top:4px;">Messages persist inside cali-vault.enc.json and sync live between Floating Orb Pop-Ups and the full app.</p></div>';
    feed.querySelectorAll("[data-retry-last]").forEach((b) => b.addEventListener("click", () => { if (st.lastPrompt) sendChat(st.lastPrompt); }));
    feed.scrollTop = feed.scrollHeight;

    $("chat-chips").innerHTML = st.chatChips.map((c) => '<button type="button" class="btn btn-sm btn-soft shrink-0" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join("");
    $("chat-chips").querySelectorAll("[data-chip]").forEach((b) => b.addEventListener("click", () => sendChat(b.getAttribute("data-chip"))));

    const ab = $("chat-attach-bar");
    if (st.attachImg) {
      ab.classList.remove("hidden");
      ab.innerHTML = '<div class="peek-thumb-bar"><img src="' + esc(st.attachImg) + '" /><div class="flex-1 truncate" style="font-size:12px;">' + esc(st.attachName || "Photo") + '</div><button id="btn-rm-att" type="button" class="btn btn-sm btn-danger">Remove</button></div>';
      $("btn-rm-att").addEventListener("click", () => { st.attachImg = null; st.attachName = ""; renderChatFeed(); });
    } else ab.classList.add("hidden");
  }

  async function sendChat(text) {
    const msg = String(text || "").trim(); if ((!msg && !st.attachImg) || st.chatLoading) return;
    st.lastPrompt = msg || "Describe this photo"; st.chatLoading = true; st.chatChips = [];
    const img = st.attachImg; st.attachImg = null; st.attachName = "";
    await window.CaliVault.appendChatMessage({ role: "user", text: st.lastPrompt, image: img || undefined }, { skipDiskSync: true });
    renderChatFeed();
    $("chat-watchdog").classList.remove("hidden");
    $("chat-wd-text").textContent = "Thinking...";
    try {
      const out = await window.CaliBrain.runChatTurn(st.lastPrompt, { environment: st.privacy, imageDataUrl: img || undefined });
      const reply = (out.response && out.response.message) || "Done.";
      const meta = (out.model || "Cali") + (out.executed && out.executed.length ? (" • " + out.executed.join(", ")) : "");
      await window.CaliVault.appendChatMessage({ role: "cali", text: reply, meta });
      st.chatChips = (out.response && Array.isArray(out.response.suggested_replies)) ? out.response.suggested_replies.slice(0, 4) : [];
    } catch (err) {
      await window.CaliVault.appendChatMessage({ role: "cali", text: err.message || "Request failed.", meta: "Error", isError: true });
    } finally {
      st.chatLoading = false; $("chat-watchdog").classList.add("hidden"); renderChatFeed();
    }
  }

  async function handlePendingScreenPeek() {
    if (!window.CaliVault.isUnlocked()) return false;
    const cap = await window.CaliBrain.consumeScreenPeekNative();
    if (!cap || !cap.hasCapture) return false;
    openChat();
    const isShare = cap.sourcePackage === "share_sheet";
    const label = isShare ? (cap.screenText ? ("Shared to Cali:\n" + String(cap.screenText).slice(0, 260)) : "Shared photo to Cali") : "Screen Peek Capture";
    await window.CaliVault.appendChatMessage({ role: "user", text: label, image: cap.imageDataUrl || undefined }, { skipDiskSync: true });
    renderChatFeed();
    $("chat-watchdog").classList.remove("hidden"); $("chat-wd-text").textContent = isShare ? "Reading shared item..." : "Inspecting screen...";
    try {
      const out = await window.CaliBrain.analyzeScreenPeek(cap);
      await window.CaliVault.appendChatMessage({ role: "cali", text: out.message, meta: (out.model || "Cali") + " • " + (isShare ? "Shared" : "Screen Peek") });
      st.chatChips = out.chips || [];
    } catch (err) {
      await window.CaliVault.appendChatMessage({ role: "cali", text: "Capture error: " + err.message, meta: "Notice", isError: true });
    } finally {
      $("chat-watchdog").classList.add("hidden"); renderChatFeed();
    }
    return true;
  }

  function renderHistory() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const chats = b.workspace.chats || [], curId = b.workspace.activeChatId;
    $("history-body").innerHTML = chats.map((c) => '<div class="row-item"><button type="button" data-sel-cht="' + esc(c.id) + '" class="flex-1" style="text-align:left;"><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(c.title) + (c.id === curId ? " • Active" : "") + '</div><div class="sub-txt">' + (c.messages ? c.messages.length : 0) + " messages • " + new Date(c.updatedAt).toLocaleDateString() + '</div></button><button type="button" data-del-cht="' + esc(c.id) + '" class="btn btn-sm btn-danger">Del</button></div>').join("");
    $("history-body").querySelectorAll("[data-sel-cht]").forEach((x) => x.addEventListener("click", async () => { await window.CaliVault.selectChatThread(x.getAttribute("data-sel-cht")); st.historyOpen = false; $("overlay-history").classList.add("hidden"); renderChatFeed(); }));
    $("history-body").querySelectorAll("[data-del-cht]").forEach((x) => x.addEventListener("click", async () => { await window.CaliVault.deleteChatThread(x.getAttribute("data-del-cht")); renderHistory(); renderChatFeed(); }));
  }

  // =========================================================================
  // 6. GEMINI-CANVAS ARTIFACT STUDIO & DETAIL SHEETS (LAN / NODE / DIFF)
  // =========================================================================
  function openCanvas(artId) { st.cvOpen = true; st.cvArtId = artId; st.cvMode = "preview"; $("overlay-canvas").classList.remove("hidden"); renderCanvasStage(); }
  function closeCanvas() { st.cvOpen = false; $("overlay-canvas").classList.add("hidden"); render(); }

  function renderCanvasStage() {
    const b = window.CaliVault.getBrain(), art = b && (b.workspace.artifacts || []).find((a) => a.id === st.cvArtId);
    if (!art) return closeCanvas();
    const fmt = String(art.format || "md").toLowerCase(), isHtml = fmt === "html" || fmt === "htm" || fmt === "svg" || /^\s*<(!DOCTYPE|html|svg)/i.test(art.content || "");
    $("cv-title").textContent = art.title; $("cv-meta").textContent = fmt.toUpperCase() + (isHtml ? " • LIVE CANVAS" : " • DOCUMENT");
    $("btn-cv-save").classList.toggle("hidden", st.cvMode !== "code" || art.is_image);
    document.querySelectorAll("[data-cv-mode]").forEach((x) => x.classList.toggle("active", x.getAttribute("data-cv-mode") === st.cvMode));
    const stage = $("cv-stage");
    if (st.cvMode === "preview") {
      if (art.is_image) stage.innerHTML = '<div style="padding:14px;text-align:center;"><img src="' + esc(art.content) + '" style="max-width:100%;border-radius:14px;" /></div>';
      else if (isHtml) {
        stage.innerHTML = ""; const ifr = document.createElement("iframe"); ifr.className = "cv-iframe"; ifr.setAttribute("sandbox", "allow-scripts allow-forms allow-modals");
        ifr.srcdoc = fmt === "svg" ? ("<!doctype html><html><body style=\"margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#0E0E14;\">" + art.content + "</body></html>") : art.content;
        stage.appendChild(ifr);
      } else {
        const safe = esc(art.content || "").replace(/^### (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h2>$1</h2>").replace(/^# (.+)$/gm, "<h1>$1</h1>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br/>");
        stage.innerHTML = '<div class="md-view">' + safe + '</div>';
      }
    } else if (st.cvMode === "code") {
      stage.innerHTML = '<textarea id="cv-ed" class="cv-code"></textarea>'; $("cv-ed").value = art.content || "";
    } else {
      const hist = art.history || [];
      if (!hist.length) stage.innerHTML = '<div class="md-view"><p class="sub-txt">No previous snapshots yet.</p></div>';
      else {
        const diff = window.CaliBrain.computeLineDiff(hist[0].content, art.content);
        stage.innerHTML = '<div class="overlay-body"><div class="flex justify-between items-center"><span class="sub-txt">vs Previous Snapshot</span><button id="btn-cv-rest" type="button" class="btn btn-sm btn-primary">Restore</button></div><pre class="diff-pre">' + diff.map((d) => '<span class="diff-' + d.type + '">' + (d.type === "add" ? "+ " : (d.type === "del" ? "- " : "  ")) + esc(d.text) + '</span>').join("") + '</pre></div>';
        $("btn-cv-rest").addEventListener("click", async () => { await window.CaliBrain.restoreArtifactSnapshot(art.id, 0); st.cvMode = "preview"; renderCanvasStage(); toast("Restored snapshot"); });
      }
    }
    const skills = (b.workspace && b.workspace.skills) || [];
    $("cv-skill-strip").innerHTML = '<button id="cv-2p" type="button" class="btn btn-sm ' + (st.cvTwoPass ? "btn-primary" : "") + ' shrink-0">2-Pass: ' + (st.cvTwoPass ? "On" : "Off") + '</button><button type="button" class="btn btn-sm ' + (!st.cvSkill ? "btn-primary" : "") + ' shrink-0" data-cv-sk="">Auto</button>' + skills.slice(0, 8).map((sk) => '<button type="button" class="btn btn-sm ' + (st.cvSkill === sk.slug ? "btn-primary" : "") + ' shrink-0" data-cv-sk="' + esc(sk.slug) + '">@' + esc(sk.slug) + '</button>').join("");
    $("cv-2p").addEventListener("click", () => { st.cvTwoPass = !st.cvTwoPass; renderCanvasStage(); });
    $("cv-skill-strip").querySelectorAll("[data-cv-sk]").forEach((x) => x.addEventListener("click", () => { st.cvSkill = x.getAttribute("data-cv-sk") || ""; renderCanvasStage(); }));
  }

  function openDetail(title, sub, html) { st.detailOpen = true; $("detail-title").textContent = title; $("detail-sub").textContent = sub || ""; $("detail-body").innerHTML = html; $("overlay-detail").classList.remove("hidden"); }
  function closeDetail() { st.detailOpen = false; $("overlay-detail").classList.add("hidden"); render(); }

  function openNodeDetail(nodeId) {
    const b = window.CaliVault.getBrain(), n = b && b.memory_core.nodes.find((x) => x.id === nodeId); if (!n) return;
    openDetail(n.value, (n.category || "").toUpperCase() + " • " + (n.scope || "personal"), [
      '<div class="card stack"><label class="stack" style="gap:4px;"><span class="sub-txt">Summary</span><input id="nd-val" class="inp" value="' + esc(n.value) + '" /></label><label class="stack" style="gap:4px;"><span class="sub-txt">Details</span><textarea id="nd-det" class="inp" style="height:90px;padding:10px;">' + esc(n.details || "") + '</textarea></label><div class="grid-2"><button id="nd-scope" type="button" class="btn btn-soft">Scope: ' + esc(n.scope || "personal") + '</button><button id="nd-save" type="button" class="btn btn-primary">Save</button></div><button id="nd-del" type="button" class="btn btn-danger w-full">Delete Memory</button></div>'
    ].join(""));
    $("nd-scope").addEventListener("click", async () => { n.scope = n.scope === "shared" ? "personal" : "shared"; await window.CaliVault.seal(); openNodeDetail(n.id); });
    $("nd-save").addEventListener("click", async () => { n.value = $("nd-val").value.trim() || n.value; n.details = $("nd-det").value.trim(); n.updated_at = new Date().toISOString(); await window.CaliVault.seal(); toast("Memory updated"); closeDetail(); });
    $("nd-del").addEventListener("click", async () => { b.memory_core.nodes = b.memory_core.nodes.filter((x) => x.id !== n.id); await window.CaliVault.seal(); toast("Deleted"); closeDetail(); });
  }

  function openLanDetail(ip) {
    const b = window.CaliVault.getBrain(), saved = (b.workspace.lanDevices || []).find((x) => x.ip === ip), live = st.lanDevices.find((x) => x.ip === ip);
    const d = Object.assign({ ip, name: ip, port: 80, service: "lan", mac: "", controls: [] }, live || {}, saved || {});
    const renderLanBody = () => {
      openDetail(d.name || d.ip, d.ip + (d.port ? ":" + d.port : ""), [
        '<div class="card stack"><div class="grid-2"><button id="ld-probe" type="button" class="btn btn-primary">Ping &amp; Probe</button><button id="ld-admin" type="button" class="btn">Web Admin</button><button id="ld-cast" type="button" class="btn">Inspect Cast</button><button id="ld-wol" type="button" class="btn">Wake-on-LAN</button></div><div id="ld-out" class="mono sub-txt"></div></div>',
        '<div class="card stack"><div class="s-title">Save Device Profile</div><input id="ld-name" class="inp inp-sm" value="' + esc(d.name) + '" placeholder="Nickname" /><input id="ld-mac" class="inp inp-sm mono" value="' + esc(d.mac || "") + '" placeholder="MAC (AA:BB:CC:DD:EE:FF)" /><button id="ld-save" type="button" class="btn btn-sm btn-primary">Save</button></div>',
        '<div class="card stack"><div class="s-title">1-Tap Local Smart Controls</div>' + (d.controls || []).map((c, i) => '<div class="row-item"><span class="truncate" style="font-size:12px;">' + esc(c.label) + '</span><div class="flex gap-1"><button type="button" class="btn btn-sm btn-primary" data-lc-r="' + i + '">Run</button><button type="button" class="btn btn-sm btn-danger" data-lc-d="' + i + '">&times;</button></div></div>').join("") + '<input id="lc-lbl" class="inp inp-sm" placeholder="Button name" /><div class="grid-2"><select id="lc-meth" class="inp inp-sm"><option value="POST">POST</option><option value="GET">GET</option></select><input id="lc-url" class="inp inp-sm" value="http://' + esc(d.ip) + '" /></div><input id="lc-body" class="inp inp-sm mono" placeholder="Optional JSON body" /><button id="lc-add" type="button" class="btn btn-sm">+ Add Control</button></div>'
      ].join(""));
      $("ld-probe").addEventListener("click", async () => { $("ld-out").textContent = "Probing..."; const r = await window.CaliBrain.probeLanDevice(d.ip); $("ld-out").textContent = r.ok ? ("Ping " + r.latencyMs + "ms | Ports: " + (r.openPorts || []).join(", ")) : (r.error || "Unreachable"); });
      $("ld-admin").addEventListener("click", () => window.CaliBrain.openUrlNative((d.port === 443 ? "https://" : "http://") + d.ip + (d.port && d.port !== 80 && d.port !== 443 ? ":" + d.port : "")));
      $("ld-cast").addEventListener("click", async () => { const r = await window.CaliBrain.inspectCastDevice(d.ip); $("ld-out").textContent = r.ok ? ("Cast: " + r.name) : ("Cast error: " + r.error); });
      $("ld-wol").addEventListener("click", async () => { const mac = $("ld-mac").value.trim() || d.mac; if (!mac) return toast("Enter MAC first"); const r = await window.CaliBrain.wakeLanDevice(mac); $("ld-out").textContent = r.ok ? ("WoL sent to " + mac) : r.error; });
      $("ld-save").addEventListener("click", async () => { d.name = $("ld-name").value.trim() || d.ip; d.mac = $("ld-mac").value.trim(); await window.CaliBrain.saveLanDeviceProfile(d); toast("Device saved"); renderLanBody(); });
      $("lc-add").addEventListener("click", async () => { const lbl = $("lc-lbl").value.trim(), url = $("lc-url").value.trim(); if (!lbl || !url) return; d.controls = d.controls || []; d.controls.push({ label: lbl, method: $("lc-meth").value, url, body: $("lc-body").value.trim() }); await window.CaliBrain.saveLanDeviceProfile(d); renderLanBody(); });
      $("detail-body").querySelectorAll("[data-lc-r]").forEach((x) => x.addEventListener("click", async () => { const r = await window.CaliBrain.executeLanHttpControl(d.controls[parseInt(x.getAttribute("data-lc-r"), 10)]); $("ld-out").textContent = r.ok ? ("HTTP " + r.status + " OK") : (r.error || "Failed"); }));
      $("detail-body").querySelectorAll("[data-lc-d]").forEach((x) => x.addEventListener("click", async () => { d.controls.splice(parseInt(x.getAttribute("data-lc-d"), 10), 1); await window.CaliBrain.saveLanDeviceProfile(d); renderLanBody(); }));
    };
    renderLanBody();
  }

  function openVaultDiffDetail(env) {
    openDetail("Vault Backup Diff", "Inspect before restoring", '<div class="card stack"><input id="vd-pass" type="password" class="inp" placeholder="Backup passphrase..." /><button id="vd-go" type="button" class="btn btn-primary">Inspect Diff</button><div id="vd-out" class="stack"></div></div>');
    $("vd-go").addEventListener("click", async () => {
      try {
        const p = $("vd-pass").value, r = await window.CaliVault.peekVaultDiff(p, env);
        $("vd-out").innerHTML = '<div class="card-sm stack">' + r.summaryLines.map((l) => '<div style="font-size:12px;">' + esc(l) + '</div>').join("") + '</div><button id="vd-apply" type="button" class="btn btn-primary">Confirm Restore Backup</button>';
        $("vd-apply").addEventListener("click", async () => { await window.CaliVault.unlock(p, env); toast("Vault restored"); closeDetail(); });
      } catch (e) { toast(e.message); }
    });
  }

  function openRotatePassDetail() {
    openDetail("Rotate Vault Passphrase", "Re-derives 600k PBKDF2 key", '<div class="card stack"><input id="rp1" type="password" class="inp" placeholder="New passphrase (min 4 chars)" /><input id="rp2" type="password" class="inp" placeholder="Confirm new passphrase" /><button id="rp-go" type="button" class="btn btn-primary">Rotate &amp; Re-Seal</button></div>');
    $("rp-go").addEventListener("click", async () => {
      const a = $("rp1").value.trim(), b = $("rp2").value.trim(); if (a.length < 4 || a !== b) return toast("Passphrases must match (min 4 chars)");
      await window.CaliVault.rotatePassphrase(a); toast("Passphrase rotated"); closeDetail();
    });
  }

  // =========================================================================
  // 7. DUAL-AUDIOCONTEXT LIVE VOICE & CALI SIGHT (16kHz MIC / 24kHz PLAYBACK)
  // =========================================================================
  function to16kB64(f32, srcRate) {
    const ratio = srcRate / 16000, len = Math.max(1, Math.floor(f32.length / ratio)), pcm = new Int16Array(len);
    for (let i = 0; i < len; i++) { const v = Math.max(-1, Math.min(1, f32[Math.floor(i * ratio)] || 0)); pcm[i] = v < 0 ? v * 0x8000 : v * 0x7FFF; }
    const bytes = new Uint8Array(pcm.buffer); let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin);
  }
  function playPcm24k(b64) {
    if (st.stealth) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!playCtx) playCtx = new AC({ sampleRate: 24000 });
      if (playCtx.state === "suspended") playCtx.resume();
      const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const dv = new DataView(bytes.buffer), samples = bytes.length / 2, buf = playCtx.createBuffer(1, samples, 24000), ch = buf.getChannelData(0);
      for (let i = 0; i < samples; i++) ch[i] = dv.getInt16(i * 2, true) / 32768;
      const src = playCtx.createBufferSource(); src.buffer = buf; src.connect(playCtx.destination);
      const at = Math.max(playCtx.currentTime, nextPlay); src.start(at); nextPlay = at + buf.duration;
    } catch {}
  }
  function stopAudioStreams() {
    clearTimeout(sightTimer); sightTimer = null; voiceReady = false;
    try { if (liveWs) liveWs.close(); } catch {} liveWs = null;
    try { if (micProc) micProc.disconnect(); } catch {} micProc = null;
    try { if (micSink) micSink.disconnect(); } catch {} micSink = null;
    try { if (micStream) micStream.getTracks().forEach((t) => t.stop()); } catch {} micStream = null;
    try { if (micCtx) micCtx.close(); } catch {} micCtx = null;
    try { if (playCtx) playCtx.close(); } catch {} playCtx = null; nextPlay = 0;
    window.CaliBrain.setVoiceForegroundActive(false);
  }
  async function startLiveSession(forSight) {
    stopAudioStreams();
    const b = window.CaliVault.getBrain(); if (!b) return toast("Unlock vault first");
    const cands = await window.CaliBrain.getVoiceCandidates(b); const c = cands[0];
    if (!forSight) { $("voice-model-pill").textContent = c.model + " • " + c.keySlot; $("voice-status").textContent = "Connecting..."; }
    else { $("sight-out").textContent = "Connecting Live Sight (" + c.model + ")..."; }
    await window.CaliBrain.setVoiceForegroundActive(true, forSight ? "Cali Sight Live Guide" : "Cali Live Voice");
    const ws = new WebSocket("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" + encodeURIComponent(c.key));
    liveWs = ws;
    ws.onopen = async () => {
      const sys = forSight ? window.CaliBrain.getSightSystemInstruction(b, st.sightMode) : ("You are Cali, a calm personal companion for " + (b.profile.userName || "the user") + ".");
      ws.send(JSON.stringify({ setup: { model: "models/" + c.model, generationConfig: { responseModalities: st.stealth ? ["TEXT"] : ["AUDIO"] }, contextWindowCompression: { slidingWindow: {} }, sessionResumption: resumeHandle ? { handle: resumeHandle } : {}, systemInstruction: { parts: [{ text: sys }] }, tools: window.CaliBrain.LIVE_VOICE_TOOLS } }));
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
        const AC = window.AudioContext || window.webkitAudioContext; micCtx = new AC();
        const src = micCtx.createMediaStreamSource(micStream); micProc = micCtx.createScriptProcessor(4096, 1, 1);
        micSink = micCtx.createGain(); micSink.gain.value = 0;
        micProc.onaudioprocess = (ev) => { if (!voiceReady || !liveWs || liveWs.readyState !== 1) return; if (!forSight && !st.voiceMicOn) return; liveWs.send(JSON.stringify({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: to16kB64(ev.inputBuffer.getChannelData(0), micCtx.sampleRate) } } })); };
        src.connect(micProc); micProc.connect(micSink); micSink.connect(micCtx.destination);
      } catch (e) { toast("Mic error: " + e.message); }
    };
    ws.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(ev.data instanceof Blob ? await ev.data.text() : String(ev.data));
        if (msg.sessionResumptionUpdate && msg.sessionResumptionUpdate.newHandle) resumeHandle = msg.sessionResumptionUpdate.newHandle;
        if (msg.setupComplete !== undefined) {
          voiceReady = true;
          if (forSight) { $("sight-out").textContent = "Live Sight active. Point camera and speak."; startSightFrameLoop(); }
          else { st.voiceMicOn = true; $("voice-status").textContent = "Listening"; }
        }
        const calls = msg.toolCall && msg.toolCall.functionCalls;
        if (Array.isArray(calls)) {
          const resp = []; for (const fc of calls) { const out = await window.CaliBrain.executeVoiceTool(fc.name, fc.args || {}); if (out.label) toast(out.label); resp.push({ id: fc.id, name: fc.name, response: out.result }); }
          if (ws.readyState === 1) ws.send(JSON.stringify({ toolResponse: { functionResponses: resp } }));
        }
        for (const p of (msg.serverContent?.modelTurn?.parts || [])) {
          if (p.inlineData?.data) playPcm24k(p.inlineData.data);
          if (forSight && p.text) $("sight-out").textContent = p.text;
        }
      } catch {}
    };
    ws.onclose = () => { voiceReady = false; };
  }

  function openVoiceHud() { st.voiceOpen = true; st.voiceMicOn = true; $("overlay-voice").classList.remove("hidden"); startLiveSession(false).catch((e) => toast(e.message)); }
  function closeVoiceHud() { st.voiceOpen = false; st.voiceMicOn = false; stopAudioStreams(); $("overlay-voice").classList.add("hidden"); }

  function captureSightFrame(maxDim, q) {
    const v = $("sight-video"), c = $("sight-canvas"); if (!v || !v.videoWidth) return null;
    let w = v.videoWidth, h = v.videoHeight; if (w > maxDim || h > maxDim) { const r = Math.min(maxDim / w, maxDim / h); w = Math.round(w * r); h = Math.round(h * r); }
    c.width = w; c.height = h; c.getContext("2d").drawImage(v, 0, 0, w, h);
    const dc = $("sight-diff-canvas"), dctx = dc.getContext("2d", { willReadFrequently: true }); dctx.drawImage(v, 0, 0, 32, 32);
    const rgba = dctx.getImageData(0, 0, 32, 32).data, gray = new Uint8Array(1024);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j++) gray[j] = (rgba[i] * 3 + rgba[i + 1] * 6 + rgba[i + 2]) / 10;
    return { dataUrl: c.toDataURL("image/jpeg", q || 0.72), gray };
  }
  function startSightFrameLoop() {
    clearTimeout(sightTimer);
    const tick = () => {
      if (!st.sightOpen || !st.sightLiveOn) return;
      let delay = 1100; const f = captureSightFrame(640, 0.68);
      if (f && voiceReady && liveWs && liveWs.readyState === 1) {
        const diff = window.CaliBrain.computeGrayDiff(sightPrevGray, f.gray); sightPrevGray = f.gray;
        const mv = diff >= 7.5; delay = mv ? 1050 : 3800;
        $("sight-fps").textContent = "LIVE " + st.sightMode.toUpperCase() + " • " + (mv ? "1.0 FPS" : "0.25 FPS STEADY");
        liveWs.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: "image/jpeg", data: f.dataUrl.split(",")[1] }] } }));
      }
      sightTimer = setTimeout(tick, delay);
    };
    sightTimer = setTimeout(tick, 600);
  }
  async function openSight(mode) {
    st.sightMode = mode === "confirm" ? "confirm" : "guide"; st.sightOpen = true; st.sightLiveOn = false; sightPrevGray = null;
    $("overlay-sight").classList.remove("hidden");
    try {
      sightStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      $("sight-video").srcObject = sightStream; await $("sight-video").play().catch(() => {}); sightTrack = sightStream.getVideoTracks()[0] || null;
    } catch (e) { $("sight-out").textContent = "Camera permission needed: " + e.message; }
  }
  function closeSight() {
    st.sightOpen = false; st.sightLiveOn = false; stopAudioStreams();
    if (sightTrack && st.sightTorch) { try { sightTrack.applyConstraints({ advanced: [{ torch: false }] }); } catch {} }
    if (sightStream) { sightStream.getTracks().forEach((t) => t.stop()); sightStream = null; }
    sightTrack = null; st.sightTorch = false; $("overlay-sight").classList.add("hidden");
  }

  // =========================================================================
  // 8. JARVIS 3D MEMORY CORE CANVAS (PAUSES AUTOMATICALLY WHEN HIDDEN)
  // =========================================================================
  function startJarvisCanvas(b) {
    const cvs = $("jarvis-canvas"); if (!cvs) return;
    const ctx = cvs.getContext("2d"), dpr = Math.min(2, window.devicePixelRatio || 1);
    cvs.width = Math.max(10, Math.round(cvs.clientWidth * dpr)); cvs.height = Math.max(10, Math.round(cvs.clientHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const orbs = (b.memory_core.nodes || []).slice(0, 14).map((n, i) => ({ a: i * 1.1, r: 46 + (i % 3) * 16, y: ((i % 3) - 1) * 16, col: ["#7C6AE6", "#34D399", "#38BDF8", "#E8CFA2", "#FB7185"][i % 5] }));
    let t = 0;
    const loop = () => {
      if (document.hidden || st.pillar !== "core" || st.coreTab !== "graph" || !$("jarvis-canvas")) { coreRaf = null; return; }
      const w = cvs.clientWidth, h = cvs.clientHeight, cx = w / 2, cy = h / 2;
      ctx.clearRect(0, 0, w, h); t += 0.012;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.25);
      for (let i = 0; i < 60; i++) { const ang = (i / 60) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(ang) * (i % 5 === 0 ? 70 : 74), Math.sin(ang) * (i % 5 === 0 ? 70 : 74)); ctx.lineTo(Math.cos(ang) * 78, Math.sin(ang) * 78); ctx.strokeStyle = i % 5 === 0 ? "rgba(124,106,230,0.55)" : "rgba(124,106,230,0.18)"; ctx.stroke(); }
      ctx.restore();
      orbs.forEach((o) => { const x = cx + Math.cos(o.a + t * 0.65) * o.r, y = cy + Math.sin(o.a + t * 0.65) * (o.r * 0.42) + o.y; const g = ctx.createRadialGradient(x, y, 0, x, y, 9); g.addColorStop(0, o.col); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill(); });
      const p = 15 + Math.sin(t * 2.4) * 2.5, cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, p * 2.2); cg.addColorStop(0, "#FFFFFF"); cg.addColorStop(0.4, "rgba(196,181,253,0.55)"); cg.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, p * 2.2, 0, Math.PI * 2); ctx.fill();
      coreRaf = requestAnimationFrame(loop);
    };
    coreRaf = requestAnimationFrame(loop);
  }

  // =========================================================================
  // 9. BOOT, LIFECYCLE, LAUNCH ACTIONS & STATIC EVENT WIRING
  // =========================================================================
  async function onVaultUnlocked() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    st.cvTwoPass = b.profile.models.coderTwoPass !== false;
    if (!b.profile.models.chatPrimary && b.keys.K0) { window.CaliBrain.fetchAvailableModels(b, { freeOnly: true, autoSelect: true }).catch(() => {}); }
    const [tel, wx, greet, ov, bio] = await Promise.all([
      window.CaliBrain.getNativeTelemetry().catch(() => null),
      window.CaliBrain.fetchWeatherAndCalamity(b.profile.location || {}).catch(() => ({ weather: null, calamity: { active: false } })),
      window.CaliBrain.generateDynamicGreeting(b).catch(() => ""),
      window.CaliBrain.getOverlayStatus().catch(() => st.ov),
      window.CaliVault.getBiometricStatus().catch(() => ({ available: false, enrolled: false }))
    ]);
    st.telemetry = tel; st.weather = wx.weather; st.calamity = wx.calamity; st.greeting = greet; st.ov = ov;
    st.bioAvail = Boolean(bio.available); st.bioEnrolled = Boolean(bio.enrolled);
    applyPopupHost(Boolean(ov.isPopup || st.pendingPopup));
    window.CaliBrain.syncHomeWidget(b, { greeting: greet });
    window.CaliBrain.resumePendingResearch();
    window.CaliBrain.pullBackgroundWatcherResults().then((c) => { if (c > 0) toast(c + " Watcher(s) changed"); });
    window.CaliBrain.consumeAgencyMemoryUpdates();
    render();
    if (st.pendingAction) { const a = st.pendingAction, p = st.pendingPopup; st.pendingAction = null; st.pendingPopup = false; executeLaunchAction(a, p); }
    else if (st.popupMode) { openChat(); }
  }

  async function executeLaunchAction(action, isPopup) {
    if (!action || !window.CaliVault.isUnlocked()) return;
    await window.CaliVault.syncFromDiskIfNewer();
    st.ov = await window.CaliBrain.getOverlayStatus();
    applyPopupHost(Boolean(isPopup || st.ov.isPopup || action === "popup_chat" || action === "screen_peek"));
    if (action === "screen_peek") { const ran = await handlePendingScreenPeek(); if (!ran) openChat(); }
    else if (action === "popup_chat" || action === "chat") { openChat(); setTimeout(() => { if ($("chat-input")) $("chat-input").focus(); }, 80); }
    else if (action === "voice") { applyPopupHost(false); openVoiceHud(); }
    else if (action === "sight") { applyPopupHost(false); openSight("guide"); }
    else if (action === "research" || action === "resume_research") { applyPopupHost(false); st.pillar = "studio"; st.studioTab = "research"; window.CaliBrain.resumePendingResearch(); render(); }
    else if (action === "watchers") { applyPopupHost(false); st.pillar = "system"; st.systemTab = "auto"; render(); }
    else if (typeof action === "string" && action.startsWith("nfc:")) { const r = await window.CaliBrain.evaluateCaliFlows("nfc_tag", action.slice(4)); toast(r.length ? ("NFC Flow: " + r[0].flow) : "NFC scanned"); }
  }

  function lockNow() {
    closeSight(); closeVoiceHud(); closeCanvas(); closeDetail(); st.chatOpen = false; $("overlay-chat").classList.add("hidden");
    window.CaliVault.lock(); st.authMode = "unlock"; render();
  }

  // Static Navigation & Control Wiring
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", () => { st.pillar = btn.getAttribute("data-pillar"); render(); }));
  $("btn-privacy").addEventListener("click", () => { st.privacy = st.privacy === "private" ? "shared" : "private"; toast(st.privacy === "private" ? "Private Mode" : "Shared Room Mode"); render(); });
  $("btn-stealth").addEventListener("click", () => setGlobalStealth(!st.stealth));
  $("qr-sight").addEventListener("click", () => openSight("guide"));
  $("qr-peek").addEventListener("click", () => window.CaliBrain.triggerScreenPeekNative());
  $("qr-orb").addEventListener("click", async () => {
    st.ov = await window.CaliBrain.getOverlayStatus();
    if (!st.ov.overlayGranted) { toast("Grant Display Over Apps first"); await window.CaliBrain.requestOverlayPermission(); return; }
    const next = !st.ov.orbRunning; await window.CaliBrain.setFloatingOrbRunning(next); st.ov = await window.CaliBrain.getOverlayStatus();
    toast(next ? "Radial Floating Orb Active" : "Floating Orb Stopped"); render();
  });
  $("qr-hud").addEventListener("click", async () => {
    if (st.hudWakeLock) { try { await st.hudWakeLock.release(); } catch {} st.hudWakeLock = null; toast("Desk HUD Off"); }
    else if (navigator.wakeLock) { try { st.hudWakeLock = await navigator.wakeLock.request("screen"); toast("Desk HUD WakeLock On"); } catch { toast("WakeLock unavailable"); } }
    render();
  });

  // Center Ask Cali Button: Tap = Chat, Hold = Live Voice
  let holdT = null, held = false;
  $("btn-ask-cali").addEventListener("pointerdown", () => { held = false; holdT = setTimeout(() => { held = true; openVoiceHud(); }, 420); });
  $("btn-ask-cali").addEventListener("pointerup", () => { clearTimeout(holdT); if (!held) openChat(); });
  $("btn-ask-cali").addEventListener("pointerleave", () => clearTimeout(holdT));

  // Chat, History, Voice, Sight, Canvas & Detail Overlay Controls
  $("btn-chat-back").addEventListener("click", closeChat);
  $("btn-chat-expand").addEventListener("click", async () => { await window.CaliVault.seal({ immediateDiskSync: true }); await window.CaliBrain.expandPopupToFullApp("chat"); });
  $("btn-chat-new").addEventListener("click", async () => { await window.CaliVault.createChatThread("New Chat"); st.chatChips = []; renderChatFeed(); toast("Started new encrypted thread"); });
  $("btn-chat-history").addEventListener("click", () => { st.historyOpen = true; $("overlay-history").classList.remove("hidden"); renderHistory(); });
  $("btn-hist-back").addEventListener("click", () => { st.historyOpen = false; $("overlay-history").classList.add("hidden"); });
  $("btn-hist-new").addEventListener("click", async () => { await window.CaliVault.createChatThread("New Chat"); st.historyOpen = false; $("overlay-history").classList.add("hidden"); renderChatFeed(); });
  $("btn-chat-voice").addEventListener("click", openVoiceHud);
  $("btn-chat-cancel").addEventListener("click", () => window.CaliBrain.cancelActiveTurn());
  $("chat-img-input").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = async () => { st.attachImg = await window.CaliBrain.compressImageDataUrl(r.result); st.attachName = f.name; renderChatFeed(); }; r.readAsDataURL(f); e.target.value = ""; });
  $("chat-form").addEventListener("submit", (e) => { e.preventDefault(); const v = $("chat-input").value; $("chat-input").value = ""; sendChat(v); });

  $("btn-voice-close").addEventListener("click", closeVoiceHud);
  $("btn-voice-mic").addEventListener("click", () => { st.voiceMicOn = !st.voiceMicOn; $("voice-status").textContent = st.voiceMicOn ? "Listening" : "Muted"; });

  $("btn-sight-close").addEventListener("click", closeSight);
  $("btn-sight-guide").addEventListener("click", () => { st.sightMode = "guide"; $("btn-sight-guide").classList.add("btn-primary"); $("btn-sight-confirm").classList.remove("btn-primary"); });
  $("btn-sight-confirm").addEventListener("click", () => { st.sightMode = "confirm"; $("btn-sight-confirm").classList.add("btn-primary"); $("btn-sight-guide").classList.remove("btn-primary"); });
  $("btn-sight-torch").addEventListener("click", async () => { if (!sightTrack) return; st.sightTorch = !st.sightTorch; try { await sightTrack.applyConstraints({ advanced: [{ torch: st.sightTorch }] }); toast(st.sightTorch ? "Torch On" : "Torch Off"); } catch { st.sightTorch = false; toast("Torch unsupported"); } });
  $("btn-sight-snap").addEventListener("click", async () => { const f = captureSightFrame(960, 0.8); if (!f) return toast("Camera starting..."); $("sight-out").textContent = "Inspecting frame..."; try { const r = await window.CaliBrain.analyzeSightSnapshot(f.dataUrl, st.sightMode, $("sight-q").value); $("sight-out").textContent = r.summary; } catch (e) { $("sight-out").textContent = e.message; } });
  $("sight-ask-form").addEventListener("submit", (e) => { e.preventDefault(); $("btn-sight-snap").click(); });
  $("btn-sight-live").addEventListener("click", () => { st.sightLiveOn = !st.sightLiveOn; $("btn-sight-live").textContent = st.sightLiveOn ? "Stop Live Guide" : "Start Live Guide"; if (st.sightLiveOn) startLiveSession(true).catch((e) => toast(e.message)); else stopAudioStreams(); });

  $("btn-cv-close").addEventListener("click", closeCanvas);
  document.querySelectorAll("[data-cv-mode]").forEach((x) => x.addEventListener("click", () => { st.cvMode = x.getAttribute("data-cv-mode"); renderCanvasStage(); }));
  $("btn-cv-save").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a && $("cv-ed")) { await window.CaliBrain.createOrUpdateArtifact(b, { id: a.id, title: a.title, format: a.format, content: $("cv-ed").value }); st.cvMode = "preview"; renderCanvasStage(); toast("Saved"); } });
  $("btn-cv-copy").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.copyToClipboardNative(a.content || ""); toast("Copied"); } });
  $("btn-cv-stenn").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.copyToClipboardNative(window.CaliBrain.formatStennSnippet(a)); toast("Copied stenn.app JSON snippet"); } });
  $("btn-cv-export").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.exportArtifactToDevice(a); toast("Exported"); } });
  $("cv-copilot-form").addEventListener("submit", async (e) => {
    e.preventDefault(); const q = ($("cv-copilot-input").value || "").trim(); if (!q || !st.cvArtId) return;
    $("cv-copilot-input").value = ""; $("btn-cv-send").textContent = "..."; toast("Updating via Studio Coder...");
    try { const r = await window.CaliBrain.editArtifactWithCali(st.cvArtId, q, { skillSlug: st.cvSkill, twoPass: st.cvTwoPass }); st.cvMode = "preview"; renderCanvasStage(); toast(r.reply || "Updated"); } catch (err) { toast(err.message); } finally { $("btn-cv-send").textContent = "Update"; }
  });
  $("btn-detail-back").addEventListener("click", closeDetail);

  // Brain & Cross-Window Live Listeners
  window.CaliBrain.setThinkingListener((msg) => { if (msg && $("chat-wd-text")) { $("chat-wd-text").textContent = msg; $("chat-watchdog").classList.remove("hidden"); } });
  window.CaliBrain.setResearchListener(() => render());
  window.CaliBrain.setUiActionListener((type, p) => {
    if (type === "open_sight") openSight(p && p.mode);
    else if (type === "open_voice") openVoiceHud();
    else if (type === "open_canvas" && p && p.id) openCanvas(p.id);
    else if (type === "set_stealth") setGlobalStealth(Boolean(p && p.enabled));
  });
  window.CaliVault.onSync(() => { render(); });

  // Refresh Pop-Up <-> Main App encrypted chats whenever returning to foreground
  async function onAppVisible() {
    if (!window.CaliVault.isUnlocked()) return;
    await window.CaliVault.syncFromDiskIfNewer();
    st.ov = await window.CaliBrain.getOverlayStatus();
    await handlePendingScreenPeek();
    render();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") onAppVisible(); });
  window.addEventListener("focus", onAppVisible);
  if (capPlugins.App && capPlugins.App.addListener) {
    capPlugins.App.addListener("appStateChange", ({ isActive }) => { if (isActive) onAppVisible(); });
    capPlugins.App.addListener("backButton", () => {
      if (st.sightOpen) closeSight();
      else if (st.voiceOpen) closeVoiceHud();
      else if (st.detailOpen) closeDetail();
      else if (st.historyOpen) { st.historyOpen = false; $("overlay-history").classList.add("hidden"); }
      else if (st.cvOpen) closeCanvas();
      else if (st.chatOpen) closeChat();
      else if (st.pillar !== "today") { st.pillar = "today"; render(); }
      else if (capPlugins.App.minimizeApp) capPlugins.App.minimizeApp();
    });
  }
  if (capPlugins.CaliNative && capPlugins.CaliNative.addListener) {
    capPlugins.CaliNative.addListener("launchAction", ({ action, popup }) => {
      if (window.CaliVault.isUnlocked()) executeLaunchAction(action, popup);
      else { st.pendingAction = action; st.pendingPopup = Boolean(popup); }
    });
  }

  // Boot Sequence
  (async () => {
    st.hasVault = await window.CaliVault.hasStoredVault();
    st.authMode = st.hasVault ? "unlock" : "onboard";
    const [bio, ov] = await Promise.all([window.CaliVault.getBiometricStatus(), window.CaliBrain.getOverlayStatus()]);
    st.bioAvail = Boolean(bio.available); st.bioEnrolled = Boolean(bio.enrolled); st.ov = ov;
    if (capPlugins.CaliNative && capPlugins.CaliNative.consumeLaunchAction) {
      try { const la = await capPlugins.CaliNative.consumeLaunchAction(); if (la && la.action) { st.pendingAction = la.action; st.pendingPopup = Boolean(la.popup); } } catch {}
    }
    if (ov.isPopup || st.pendingPopup) applyPopupHost(true);
    renderAuth();
    if (st.hasVault && st.bioAvail && st.bioEnrolled) {
      setTimeout(() => { if (!window.CaliVault.isUnlocked()) triggerBiometricUnlock(); }, 260);
    }
  })();
})();
