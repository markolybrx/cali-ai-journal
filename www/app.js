(function () {
  "use strict";
  try { ["cali_cached_calendar", "cali_last_greeting", "cali_last_weather", "cali_link_notified_ids"].forEach((k) => localStorage.removeItem(k)); } catch {}
  const APP_VERSION = "1.7.7";
  window.CALI_APP_VERSION = APP_VERSION;
  window.CALI_NATIVE_VERSION = "";
  const $ = (id) => document.getElementById(id);
  const cap = window.Capacitor || {};
  const capPlugins = cap.Plugins || {};
  const isNative = typeof cap.isNativePlatform === "function" && cap.isNativePlatform();
  const isPwa = !isNative;
  const isIos = (typeof cap.getPlatform === "function" && cap.getPlatform() === "ios") || /iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (isIos) { document.documentElement.classList.add("ios-compact"); document.body.classList.add("ios-compact"); }
  if (isIos && isPwa) document.body.classList.add("ios-pwa");

  function syncNativeSafeArea() {
    if (!isIos || isPwa) return;
    if (capPlugins.CaliNative && capPlugins.CaliNative.getSafeAreaInsets) {
      capPlugins.CaliNative.getSafeAreaInsets().then((ins) => {
        if (!ins) return;
        if (typeof ins.top === "number" && ins.top > 0) document.documentElement.style.setProperty("--native-sat", ins.top + "px");
        if (typeof ins.bottom === "number" && ins.bottom >= 0) document.documentElement.style.setProperty("--native-sab", ins.bottom + "px");
      }).catch(() => {});
    }
  }
  syncNativeSafeArea();
  setTimeout(syncNativeSafeArea, 450);

  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || Boolean(window.navigator.standalone);

  const ACCENT_PALETTES = [
    { id: "stenn", name: "Royal Violet", dark: { bg: "#07060D", elev: "#12111C", pri: "#5B46C6", hi: "#7C6AE6", ink: "#FFFFFF" }, light: { bg: "#F5F4F8", elev: "#FFFFFF", pri: "#5B46C6", hi: "#4330A8", ink: "#FFFFFF" } },
    { id: "cobalt", name: "Cobalt Blue", dark: { bg: "#040812", elev: "#0C1426", pri: "#0284C7", hi: "#38BDF8", ink: "#FFFFFF" }, light: { bg: "#F2F7FC", elev: "#FFFFFF", pri: "#0284C7", hi: "#0369A1", ink: "#FFFFFF" } },
    { id: "emerald", name: "Emerald", dark: { bg: "#040A08", elev: "#0B1612", pri: "#059669", hi: "#34D399", ink: "#FFFFFF" }, light: { bg: "#F2FAF6", elev: "#FFFFFF", pri: "#059669", hi: "#047857", ink: "#FFFFFF" } },
    { id: "velvet", name: "Crimson Rose", dark: { bg: "#0B0507", elev: "#180D11", pri: "#E11D48", hi: "#FB7185", ink: "#FFFFFF" }, light: { bg: "#FDF3F5", elev: "#FFFFFF", pri: "#E11D48", hi: "#BE123C", ink: "#FFFFFF" } },
    { id: "amber", name: "Solar Amber", dark: { bg: "#0A0907", elev: "#16130E", pri: "#D97706", hi: "#F59E0B", ink: "#FFFFFF" }, light: { bg: "#FCF8F2", elev: "#FFFFFF", pri: "#D97706", hi: "#B45309", ink: "#FFFFFF" } },
    { id: "champagne", name: "Champagne", dark: { bg: "#0A090D", elev: "#16141C", pri: "#B08D57", hi: "#E8CFA2", ink: "#141118" }, light: { bg: "#F8F5EE", elev: "#FFFFFF", pri: "#9A7742", hi: "#7C5E30", ink: "#FFFFFF" } },
    { id: "teal", name: "Deep Teal", dark: { bg: "#040A0B", elev: "#0C1719", pri: "#0D9488", hi: "#2DD4BF", ink: "#FFFFFF" }, light: { bg: "#F1FAF9", elev: "#FFFFFF", pri: "#0D9488", hi: "#0F766E", ink: "#FFFFFF" } },
    { id: "slate", name: "Monochrome", dark: { bg: "#08090C", elev: "#13151B", pri: "#CBD5E1", hi: "#F8FAFC", ink: "#090B10" }, light: { bg: "#F4F4F2", elev: "#FFFFFF", pri: "#18181B", hi: "#3F3F46", ink: "#FFFFFF" } }
  ];
  const PALETTES = ACCENT_PALETTES;

  const st = {
    hasVault: false, bioAvail: false, bioEnrolled: false, importedEnv: null,
    authMode: "unlock",

    obStage: 0, obLiveMode: false, obBusy: false, obDone: false, obChips: [], obName: "", obCity: "", obLang: "English", obTone: "Warm & concise", obPass: "", obK0: "", voiceLog: [], guestMode: false, homeMapExpanded: true, voiceSpeakerRole: "owner", voiceWhispering: false, wakeActive: false,
    obMsgs: [
      { role: "cali", text: "Hi, I am Cali. I am here to help you stay organized, remember what matters, and look things up whenever you need." },
      { role: "cali", text: "Let us get acquainted first — what should I call you?" }
    ],
    pillar: "home", homeTab: "tasks", memTab: "core", createTab: "projects", setTab: "look",
    colorMode: (() => { try { return JSON.parse(localStorage.getItem("cali_ui_appearance") || "{}").colorMode || "dark"; } catch { return "dark"; } })(),
    voiceOverlayStyle: "living", widgetStyle: "unified", voiceOverlayHost: false,
    visualStyle: (() => { try { return JSON.parse(localStorage.getItem("cali_ui_appearance") || "{}").visualStyle || "ferrofluid"; } catch { return "ferrofluid"; } })(), paletteId: (() => { try { return JSON.parse(localStorage.getItem("cali_ui_appearance") || "{}").paletteId || "stenn"; } catch { return "stenn"; } })(), helperQuery: "", liveMicLevel: 0, caliSpeakLevel: 0, rtTrig: "wifi_ssid", rtAct: "stealth_quiet",
    privacy: "private", stealth: false, popupMode: false, hudWakeLock: null,
    ov: { overlayGranted: false, orbRunning: false, isPopup: false, ringerSilent: false, dndActive: false },
    iosRefresh: null,
    weather: null, calamity: { active: false }, calamityOpen: false, telemetry: null, greeting: "",
    pendingAction: null, pendingPopup: false,
    chatOpen: false, chatLoading: false, thinkingLabel: "Thinking...", musicPlaying: false, musicEverActive: false, musicVolPct: null, musicTrack: "", musicArtist: "", lastPeekContext: null, chatChips: [], attachImg: null, attachName: "", lastPrompt: "",
    cvOpen: false, cvArtId: null, cvMode: "preview", cvSkill: "", cvTwoPass: true,
    skillsTab: "installed", ghDiv: "engineering", ghItems: [], ghLoading: false,
    lanWifi: null, lanDevices: [], lanScanning: false, calEvents: [], contacts: [],
    showKeys: false, showAdvAi: false, detailOpen: false, historyOpen: false,
    voiceOpen: false, voiceMicOn: false, sightOpen: false, sightMode: "guide", sightTorch: false, sightLiveOn: false,
    ptr: { x: 0.5, y: 0.45, active: false }, energy: 0.16, targetEnergy: 0.16
  };

  let liveWs = null, micCtx = null, playCtx = null, micStream = null, micProc = null, micSink = null, nextPlay = 0, voiceReady = false, resumeHandle = "";
  let sightStream = null, sightTrack = null, sightTimer = null, sightPrevGray = null;
  let animT = 0, caliSpeakQueue = [];

  function formatChatMarkdown(raw) {
    let s = esc(raw || "");
    const blocks = [];
    s = s.replace(/\`\`\`[a-zA-Z0-9_-]*\n?([\s\S]*?)\`\`\`/g, (_, code) => {
      const idx = blocks.length;
      blocks.push('<pre class="md-code-block">' + code.trim() + '</pre>');
      return "@@CBLK" + idx + "@@";
    });
    s = s.replace(/\`([^\`\n]+)\`/g, '<code class="md-inline-code">$1</code>');
    s = s.replace(/\*\*([^\*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^\*])\*([^\*\n]+)\*/g, "$1<em>$2</em>");
    const lines = s.split("\n").map((ln) => {
      const m = ln.match(/^\s*[\*\-]\s+(.+)$/);
      if (m) return '<div class="md-bullet"><span class="md-bullet-dot">&bull;</span><span>' + m[1] + '</span></div>';
      return ln;
    });
    let out = lines.join("<br/>");
    blocks.forEach((b, i) => { out = out.replace("@@CBLK" + i + "@@", b); });
    return out;
  }

  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function toast(msg, opts) {
    const o = opts || {};
    const root = $("toast-root"); if (!root) return;
    const el = document.createElement("div"); el.className = "toast";
    const span = document.createElement("span"); span.className = "truncate"; span.textContent = String(msg || "");
    const left = document.createElement("div"); left.className = "flex items-center gap-2"; left.style.minWidth = "0";
    const dot = document.createElement("span"); dot.className = "dot";
    left.appendChild(dot); left.appendChild(span);
    el.appendChild(left);
    if (typeof o.onUndo === "function") {
      const ub = document.createElement("button"); ub.type = "button"; ub.className = "toast-undo-btn"; ub.textContent = "Undo";
      ub.onclick = () => { try { o.onUndo(); } catch {} el.remove(); };
      el.appendChild(ub);
    }
    root.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .2s"; setTimeout(() => el.remove(), 220); }, o.onUndo ? 5000 : 2500);
  }
  function maskKey(k) { const s = String(k || "").trim(); if (!s) return ""; if (st.showKeys) return s; return s.length > 10 ? (s.slice(0, 5) + "••••" + s.slice(-4)) : "••••••"; }

  function drawElectricArc(ctx, x1, y1, x2, y2, color, alpha, seed) {

    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const sway = Math.sin(animT * 1.15 + seed * 2.3) * Math.min(22, len * 0.24);
    const cpx = (x1 + x2) * 0.5 + nx * sway;
    const cpy = (y1 + y2) * 0.5 + ny * sway;

    ctx.strokeStyle = rgba(color, alpha * 0.34);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    ctx.stroke();

    const steps = 6;
    let px = x1, py = y1;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps, inv = 1 - f;
      const qx = inv * inv * x1 + 2 * inv * f * cpx + f * f * x2;
      const qy = inv * inv * y1 + 2 * inv * f * cpy + f * f * y2;
      ctx.strokeStyle = rgba(color, alpha * (0.95 - f * 0.45));
      ctx.lineWidth = Math.max(0.45, (1.65 - f * 1.15));
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(qx, qy);
      ctx.stroke();
      px = qx; py = qy;
    }

    const pf = (animT * 0.42 + (seed % 1 + 1) % 1) % 1, pi = 1 - pf;
    const sx = pi * pi * x1 + 2 * pi * pf * cpx + pf * pf * x2;
    const sy = pi * pi * y1 + 2 * pi * pf * cpy + pf * pf * y2;
    ctx.fillStyle = rgba("#FFFFFF", alpha * 0.85);
    ctx.beginPath();
    ctx.arc(sx, sy, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }

  function hexRgb(hex) { const h = String(hex || "#5B46C6").replace("#", ""); const n = parseInt(h.length === 3 ? h.split("").map((x) => x + x).join("") : h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(hex, a) { const c = hexRgb(hex); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function getPalette() {
    const base = ACCENT_PALETTES.find((p) => p.id === st.paletteId) || ACCENT_PALETTES[0];
    const isLight = st.colorMode === "light";
    const t = isLight ? base.light : base.dark;
    return {
      id: base.id,
      name: base.name,
      light: isLight,
      bg: t.bg,
      elev: t.elev,
      pri: t.pri,
      hi: t.hi,
      ink: t.ink,
      text: isLight ? "#14131C" : "#FFFFFF",
      sec: isLight ? "#525066" : "#A5A3B8"
    };
  }

  function syncWidgetThemeAndAlerts(b) {
    if (!b || isPwa) return;
    const p = getPalette();
    if (capPlugins.CaliNative && capPlugins.CaliNative.setAppThemeColors) {
      capPlugins.CaliNative.setAppThemeColors({ paletteId: p.id, colorMode: st.colorMode || "dark", pri: p.pri, hi: p.hi, ink: p.ink, elev: p.elev, switchLauncherIcon: false }).catch(() => {});
    }
    let alertTitle = st.greeting || "Cali Standing By", alertSub = "All clear", alertBadge = "Ready";
    const lc = b.workspace && b.workspace.cali_link;
    const unread = lc && Array.isArray(lc.messages) ? lc.messages.find((m) => !m.read && m.fromId !== lc.myId) : null;
    const recentJob = (b.workspace.research_jobs || []).find((j) => j.status === "COMPLETED");
    const recentArt = (b.workspace.artifacts || [])[0];
    const partnerSt = window.CaliLink && window.CaliLink.isPaired() ? window.CaliLink.getPartnerStatusSummary() : null;
    if (unread) {
      alertTitle = "From " + unread.from;
      alertSub = String(unread.text || "").slice(0, 60);
      alertBadge = "Cali Link";
    } else if (recentJob && (Date.now() - new Date(recentJob.updated_at || 0).getTime() < 7200000)) {
      alertTitle = recentJob.topic || "Research Ready";
      alertSub = "Verified report ready";
      alertBadge = "Research";
    } else if (partnerSt && partnerSt.paired) { alertTitle = partnerSt.partnerName + " • " + partnerSt.label; alertSub = (partnerSt.place || "Linked") + (partnerSt.battery_pct !== null ? (" • " + partnerSt.battery_pct + "%") : ""); alertBadge = partnerSt.state === "sos" ? "SOS" : "Cali Link"; } else if (recentArt && (Date.now() - new Date(recentArt.updated_at || 0).getTime() < 3600000)) {
      alertTitle = recentArt.title || "Project Ready";
      alertSub = "Tap to open preview";
      alertBadge = "Artifact";
    }
    if (capPlugins.CaliNative && capPlugins.CaliNative.updateHomeWidget) {
      capPlugins.CaliNative.updateHomeWidget({
        greeting: st.greeting || "Cali Standing By",
        alertTitle,
        alertSub,
        alertBadge,
        widgetStyle: st.widgetStyle || "unified"
      }).catch(() => {});
    }
  }

  function applyThemeTokens() {
    const p = getPalette();
    const r = document.documentElement.style;
    r.setProperty("--bg-shell", p.bg);
    r.setProperty("--bg-elevated", p.elev);
    r.setProperty("--pri", p.pri);
    r.setProperty("--hi", p.hi);
    r.setProperty("--ink", p.ink);
    r.setProperty("--text-main", p.text);
    r.setProperty("--text-sec", p.sec);
    r.setProperty("--text-mut", p.light ? "#78758A" : "#6D6C80");
    r.setProperty("--bg-surface", p.light ? "rgba(20,18,30,0.05)" : "rgba(255,255,255,0.055)");
    r.setProperty("--bg-horizon-card", p.light ? "rgba(255,255,255,0.78)" : rgba(p.elev, 0.74));
    r.setProperty("--bg-input", p.light ? "rgba(20,18,30,0.06)" : "rgba(0,0,0,0.32)");
    r.setProperty("--border-sub", p.light ? "rgba(20,18,30,0.11)" : "rgba(255,255,255,0.095)");
    r.setProperty("--border-strong", p.light ? "rgba(20,18,30,0.18)" : "rgba(255,255,255,0.18)");
    r.setProperty("--pri-soft", rgba(p.pri, p.light ? 0.12 : 0.22));
    document.body.classList.toggle("cinema-stealth", st.stealth);
    document.body.classList.toggle("pwa-dimmed", st.stealth && isPwa);
    document.body.setAttribute("data-light-theme", p.light && !st.stealth ? "true" : "false");
    const _b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    const _pr = (_b && _b.profile && _b.profile.prefs) || {};
    document.body.setAttribute("data-text-scale", p.textScale || "normal"); document.documentElement.setAttribute("data-text-scale", _pr.textScale || "normal");
    document.documentElement.setAttribute("data-high-contrast", _pr.highContrast ? "true" : "false");
    document.documentElement.setAttribute("data-reduced-motion", _pr.reducedMotion || "auto");
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", st.stealth ? "#000000" : p.pri);
    const favLink = document.querySelector('link[rel="icon"]');
    if (favLink) {
      const dynSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="' + p.pri + '"/><rect x="17" y="25" width="7" height="14" rx="3.5" fill="' + p.ink + '" opacity="0.72"/><rect x="28.5" y="15.5" width="7" height="33" rx="3.5" fill="' + p.ink + '"/><rect x="40" y="21" width="7" height="22" rx="3.5" fill="' + p.ink + '" opacity="0.9"/></svg>';
      favLink.href = "data:image/svg+xml," + encodeURIComponent(dynSvg);
    }
  }

  function drawLivingCanvas(cvs, isExtendedHorizon) {
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) {
      cvs.width = Math.round(w * dpr); cvs.height = Math.round(h * dpr);
    }
    const ctx = cvs.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const p = getPalette();
    const cx = w * 0.5, cy = isExtendedHorizon ? h * 0.36 : h * 0.5;
    const px = st.ptr.x * w, py = st.ptr.y * h;
    const vm = st.voiceOpen ? Math.min(1.3, (st.caliSpeakLevel || 0) * 3.8) : (st.chatLoading ? 0.38 + 0.16 * Math.sin(animT * 6) : 0.06);

    if (st.visualStyle !== "calicore" && window.CaliHarmonicCore && window.CaliHarmonicCore.unmountLiving) window.CaliHarmonicCore.unmountLiving();
    if (st.visualStyle === "ferrofluid") {
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.min(w, h) * 0.6);
      glow.addColorStop(0, rgba(p.pri, 0.42 + vm * 0.24));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
      const pullX = st.ptr.active ? (px - cx) * 0.14 : 0, pullY = st.ptr.active ? (py - cy) * 0.14 : 0;
      const baseScale = Math.min(w, h) * 0.25;
      for (let layer = 2; layer >= 0; layer--) {
        ctx.beginPath();
        const pts = 88, baseR = baseScale + layer * 13;
        for (let i = 0; i <= pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const n1 = Math.sin(a * 5 + animT * (2.2 + st.energy * 2.4) + layer) * (5 + vm * 15);
          const n2 = Math.cos(a * 8 - animT * 3.1) * (3 + vm * 8);
          const pAng = Math.atan2(py - cy, px - cx);
          const att = st.ptr.active ? Math.max(0, Math.cos(a - pAng)) * 18 : 0;
          const r = baseR + n1 + n2 + att;
          const x = cx + pullX * (1 - layer * 0.25) + Math.cos(a) * r;
          const y = cy + pullY * (1 - layer * 0.25) + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = layer === 0 ? (p.light ? p.pri : "#0A0912") : rgba(layer === 1 ? p.pri : p.hi, layer === 1 ? 0.46 : 0.22);
        ctx.fill();
        ctx.strokeStyle = layer === 0 ? rgba(p.hi, 0.92) : rgba(p.hi, 0.2);
        ctx.lineWidth = layer === 0 ? 2 : 1; ctx.stroke();
      }
    } else if (st.visualStyle === "chladni") {
      const m = 3 + Math.floor((Math.sin(animT * 0.35) + 1) * 1.4) + (st.chatLoading ? 2 : 0);
      const n = 4 + (st.ptr.active ? Math.floor(st.ptr.x * 3) : 1);
      const R = Math.min(w, h) * 0.44, step = Math.max(9, Math.round(R / 10));
      for (let y = cy - R; y <= cy + R; y += step) {
        for (let x = cx - R; x <= cx + R; x += step) {
          const dx = (x - cx) / R, dy = (y - cy) / R, dist = Math.hypot(dx, dy);
          if (dist > 1) continue;
          const val = Math.cos(n * Math.PI * dx + animT * 0.55) * Math.cos(m * Math.PI * dy) - Math.cos(m * Math.PI * dx) * Math.cos(n * Math.PI * dy - animT * 0.55);
          const nodal = Math.max(0, 1 - Math.abs(val) * 3.3) * (1 - dist * 0.52);
          if (nodal > 0.14) {
            ctx.fillStyle = rgba(nodal > 0.68 ? (p.light ? p.pri : "#FFFFFF") : p.hi, nodal * (0.72 + vm * 0.26));
            ctx.beginPath(); ctx.arc(x, y, 1.3 + nodal * (2.0 + vm * 1.4), 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    } else if (st.visualStyle === "calicore") {
      if (window.CaliHarmonicCore && window.CaliHarmonicCore.syncLiving) {
        const ptrX = st.ptr.active ? (st.ptr.x - 0.5) : 0;
        const ptrY = st.ptr.active ? (st.ptr.y - 0.5) : 0;
        window.CaliHarmonicCore.syncLiving(cvs, { palette: p, time: animT, energy: vm, ptrX, ptrY });
      }
    } else {

      const hy = isExtendedHorizon ? (h * 0.34 - vm * 16) : (h * 0.6 - vm * 14);
      const g = ctx.createRadialGradient(cx, hy + 24, 12, cx, hy + 30, w * 0.88);
      g.addColorStop(0, rgba(p.hi, 0.54 + vm * 0.22));
      g.addColorStop(0.42, rgba(p.pri, 0.28));
      g.addColorStop(0.78, rgba(p.pri, 0.08));
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

      const waveCount = isExtendedHorizon ? 3 : 2;
      for (let k = 0; k < waveCount; k++) {
        const yOff = hy + k * (isExtendedHorizon ? 42 : 12);
        const alpha = k === 0 ? (0.55 + vm * 0.35) : (k === 1 ? 0.30 : 0.14);
        ctx.strokeStyle = rgba(k === 0 ? (p.light ? p.pri : "#FFFFFF") : p.hi, alpha);
        ctx.lineWidth = k === 0 ? 1.8 : 1.1;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 5) {
          const env = Math.sin((x / w) * Math.PI);
          const y = yOff + Math.sin(x * (0.022 + k * 0.008) + animT * (2.2 + k * 0.7)) * (6 + vm * 22) * env;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  function isReducedMotionActive() {
    const pref = document.documentElement.getAttribute("data-reduced-motion");
    if (pref === "on") return true;
    if (pref === "off") return false;
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  let lastAnimTs = 0;

  function drawVoiceOverlayCustom(cvs, styleName) {
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) {
      cvs.width = Math.round(w * dpr); cvs.height = Math.round(h * dpr);
    }
    const ctx = cvs.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = getPalette();
    const vm = Math.min(1.3, (st.caliSpeakLevel || 0) * 3.8 + 0.12);

    ctx.save();
    ctx.globalCompositeOperation = p.light ? "source-over" : "lighter";
    if (styleName === "halo") {

      const pad = 6;
      ctx.strokeStyle = rgba(p.hi, 0.58 + vm * 0.35);
      ctx.lineWidth = 5 + vm * 13;
      ctx.shadowColor = p.pri;
      ctx.shadowBlur = 22 + vm * 24;
      ctx.beginPath();
      ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 32);
      ctx.stroke();
      ctx.strokeStyle = rgba(p.light ? p.pri : "#FFFFFF", 0.55 + vm * 0.3);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {

      const count = 15, gap = Math.min(16, (w - 40) / count), bw = 5;
      const cx = w * 0.5, cy = h * 0.55;
      const sx = cx - ((count - 1) * gap) / 2;
      for (let i = 0; i < count; i++) {
        const dist = Math.abs(i - 7) / 7;
        const env = Math.cos(dist * Math.PI * 0.5);
        const bh = (18 + env * 86) * (0.55 + 0.45 * Math.sin(animT * 4.5 + i * 0.6)) * (0.65 + vm * 1.15);
        ctx.fillStyle = rgba(i === 7 ? (p.light ? p.pri : "#FFFFFF") : p.hi, 0.48 + env * 0.52);
        ctx.beginPath();
        ctx.roundRect(sx + i * gap - bw / 2, cy - bh / 2, bw, bh, 2.5);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function startAnimationLoop() {
    const tick = (ts) => {
      const activeAnim = st.voiceOpen || st.ptr.active || st.chatLoading;
      const minGap = isReducedMotionActive() ? 500 : (activeAnim ? 16 : 45);
      if (!document.hidden && (!lastAnimTs || ts - lastAnimTs >= minGap)) {
        lastAnimTs = ts;
        animT += 0.016;
        st.energy += (st.targetEnergy - st.energy) * 0.08;
        if (playCtx && caliSpeakQueue.length) {
          const nowT = playCtx.currentTime;
          caliSpeakQueue = caliSpeakQueue.filter((seg) => seg.end > nowT);
          const activeSeg = caliSpeakQueue.find((seg) => nowT >= seg.start && nowT <= seg.end);
          const targetSpk = activeSeg ? activeSeg.rms : 0;
          st.caliSpeakLevel += (targetSpk - st.caliSpeakLevel) * (targetSpk > st.caliSpeakLevel ? 0.35 : 0.14);
        } else {
          st.caliSpeakLevel *= 0.85;
        }
        const homeCvs = $("stage-canvas");
        if (homeCvs) drawLivingCanvas(homeCvs, st.visualStyle === "horizon");
        const obCvs = $("ob-stage-canvas");
        if (obCvs) drawLivingCanvas(obCvs, false);
        const vCvs = $("voice-stage-canvas");
        if (vCvs && st.voiceOpen) drawLivingCanvas(vCvs, false);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function syncModalInert() {
    const anyModal = st.chatOpen || st.historyOpen || st.voiceOpen || st.sightOpen || st.cvOpen || st.detailOpen;
    ["app-header", "main-viewport", "bottom-nav"].forEach((id) => { const el = $(id); if (el) el.inert = Boolean(anyModal); });
  }
  function syncScreenSecurity() { syncModalInert();
    if (!window.CaliVault.isUnlocked()) return;
    const sensitive = (st.pillar === "home" && st.homeTab === "journal") || (st.pillar === "settings" && st.setTab === "ai");
    window.CaliVault.applyScreenSecurity(sensitive);
  }

  async function setGlobalStealth(on, silent) {
    st.stealth = Boolean(on);
    document.body.classList.toggle("cinema-stealth", st.stealth);
    $("btn-stealth").classList.toggle("btn-soft", st.stealth);
    $("chat-stealth-pill").classList.toggle("hidden", !st.stealth);
    await window.CaliBrain.setStealthBrightness(st.stealth, 0.02);
    if (!silent) toast(st.stealth ? "Dim Night Mode On" : "Dim Night Mode Off");
  }

  function applyPopupHost(isPopup) {
    st.popupMode = Boolean(isPopup);
    document.body.classList.toggle("popup-host", st.popupMode);
    $("popup-grab").classList.toggle("hidden", !st.popupMode);
    $("btn-chat-expand").classList.toggle("hidden", !st.popupMode);
    if (st.popupMode && (st.ov.ringerSilent || st.ov.dndActive)) setGlobalStealth(true, true);
  }

  function renderAuth() {
    const unlocked = window.CaliVault.isUnlocked();
    const root = $("overlay-auth");
    root.classList.toggle("hidden", unlocked);
    if (unlocked) { root.innerHTML = ""; return; }

    const logoBox = '<div style="width:54px;height:54px;margin:0 auto;border-radius:16px;background:var(--pri);color:var(--ink);display:flex;align-items:center;justify-content:center;box-shadow:0 12px 32px rgba(91,70,198,0.45);"><svg width="30" height="30" viewBox="0 0 64 64" fill="none"><rect x="17" y="25" width="7" height="14" rx="3.5" fill="currentColor" opacity="0.72"/><rect x="28.5" y="15.5" width="7" height="33" rx="3.5" fill="currentColor"/><rect x="40" y="21" width="7" height="22" rx="3.5" fill="currentColor" opacity="0.9"/></svg></div>';

    if (st.authMode === "unlock" && (st.hasVault || st.importedEnv)) {
      const bioBtn = (st.bioAvail && st.bioEnrolled && !st.importedEnv)
        ? '<button id="btn-bio-go" type="button" class="btn btn-lg btn-primary w-full">Unlock with Fingerprint / Face ID</button>'
        : "";
      root.innerHTML = [
        '<div class="overlay-body no-scroll" style="justify-content:space-between;padding:max(28px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom));">',
        '  <div class="stack-lg" style="margin:auto 0;">',
        '    <div class="stack" style="text-align:center;">' + logoBox + '<h1 style="font-size:22px;font-weight:600;margin:6px 0 0;">Welcome Back</h1><p class="sub-txt">' + (st.importedEnv ? "Backup file ready — enter your passcode to restore" : "Unlock Cali to continue") + '</p></div>',
        '    <form id="unlock-form" class="card stack">',
        bioBtn,
        '      <input id="inp-unlock-pass" type="password" class="inp" placeholder="Enter your private passcode..." autocomplete="current-password" />',
        '      <button type="submit" class="btn btn-lg ' + (bioBtn ? "" : "btn-primary") + ' w-full">Unlock</button>',
        '      <div class="flex items-center justify-between" style="padding-top:6px;border-top:1px solid var(--border-sub);">',
        '        <label class="text-acc" style="font-size:11.5px;font-weight:500;cursor:pointer;">Restore Backup File<input id="inp-auth-import" type="file" accept=".json" class="hidden" /></label>',
        '        <button id="btn-to-onboard" type="button" class="text-sec" style="font-size:11.5px;text-decoration:underline;">Start Fresh</button>',
        '      </div>',
        '    </form>',
        '  </div>',
        '  <div class="text-mut" style="text-align:center;font-size:11px;">Private &amp; stored securely on your device • v' + APP_VERSION + '</div>',
        '</div>'
      ].join("");

      if ($("btn-bio-go")) $("btn-bio-go").addEventListener("click", triggerBiometricUnlock);
      $("unlock-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const pass = ($("inp-unlock-pass").value || "").trim(); if (!pass) return toast("Enter your passcode");
        toast("Unlocking your private space...");
        try { await window.CaliVault.unlock(pass, st.importedEnv); st.importedEnv = null; await onVaultUnlocked(); }
        catch (err) { toast(err.message); }
      });
      $("inp-auth-import").addEventListener("change", handleVaultFilePick);
      $("btn-to-onboard").addEventListener("click", () => { st.authMode = "onboard"; resetInterview(); renderAuth(); });
    } else {

      if (st.obStage === 0) {
        root.innerHTML = [
          '<div class="overlay-head"><span class="s-title">Welcome to Cali</span>' + (st.hasVault ? '<button id="btn-back-unlock" type="button" class="btn btn-sm">Back to Unlock</button>' : '<span class="pill">v' + APP_VERSION + '</span>') + '</div>',
          '<div style="height:148px;width:100%;flex-shrink:0;border-bottom:1px solid var(--border-sub);"><canvas id="ob-stage-canvas" style="width:100%;height:100%;display:block;"></canvas></div>',
          '<div class="overlay-body no-scroll">',
          '  <div class="stack" style="text-align:center;gap:4px;"><h1 style="font-size:1.25rem;font-weight:600;margin:0;">Let\'s wake Cali up</h1><p class="sub-txt">Set a private lock passcode and connect your AI key so Cali can interview you live.</p></div>',
          '  <form id="ob-gate-form" class="card stack">',
          '    <label class="stack" style="gap:4px;"><span class="sub-txt">Private Lock Passcode (min 4 chars)</span><input id="ob-gate-pass" type="password" class="inp" value="' + esc(st.obPass || "") + '" placeholder="Create your passcode..." autocomplete="new-password" /></label>',
          '    <label class="stack" style="gap:4px;"><span class="sub-txt">Primary AI Key (optional for live intro)</span><input id="ob-gate-k0" type="password" class="inp" value="' + esc(st.obK0 || "") + '" placeholder="Paste your AI key (or leave blank)" /></label>',
          '    <button type="submit" class="btn btn-lg btn-primary w-full">Meet Cali Live</button>',
          '    <label class="btn btn-soft w-full" style="cursor:pointer;">Restore Backup File Instead<input id="inp-auth-import" type="file" accept=".json" class="hidden" /></label>',
          '  </form>',
          '</div>'
        ].join("");
        if ($("btn-back-unlock")) $("btn-back-unlock").addEventListener("click", () => { st.authMode = "unlock"; renderAuth(); });
        if ($("inp-auth-import")) $("inp-auth-import").addEventListener("change", handleVaultFilePick);
        $("ob-gate-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const pass = ($("ob-gate-pass").value || "").trim();
          const k0 = ($("ob-gate-k0").value || "").trim();
          if (pass.length < 4) return toast("Passcode must be at least 4 characters");
          st.obPass = pass; st.obK0 = k0; st.obDone = false;
          st.obLiveMode = Boolean(k0 && navigator.onLine !== false);
          st.obStage = 1;
          if (st.obLiveMode) {
            st.obMsgs = [];
            st.obBusy = true;
            renderAuth();
            try {
              const first = await window.CaliBrain.runLiveOnboardingTurn(k0, [], "Hello Cali! Please introduce yourself warmly and start getting to know me.");
              st.obMsgs.push({ role: "cali", text: String(first.reply || "Hi, I am Cali! What should I call you?") });
              st.obChips = Array.isArray(first.chips) ? first.chips.slice(0, 3) : [];
            } catch {
              st.obLiveMode = false;
              st.obMsgs = [{ role: "cali", text: "Hi, I am Cali! Let us get acquainted — what should I call you?" }];
              st.obChips = [];
            } finally { st.obBusy = false; renderAuth(); }
          } else {
            st.obMsgs = [{ role: "cali", text: "Hi, I am Cali! What should I call you?" }];
            st.obChips = [];
            renderAuth();
          }
        });
      } else {
        const offlineChips = st.obStage === 2 ? ["My City", "Local", "Skip"] : (st.obStage === 3 ? ["English", "Filipino", "Taglish"] : (st.obStage === 4 ? ["Warm & concise", "Playful & friendly", "Short & direct"] : []));
        const chips = st.obLiveMode ? (st.obChips || []) : offlineChips;
        const canEnter = st.obDone || (!st.obLiveMode && st.obStage >= 5);
        root.innerHTML = [
          '<div class="overlay-head"><span class="s-title">' + (st.obLiveMode ? "Live Intro with Cali" : "Getting to know you") + '</span><button id="ob-skip-now" type="button" class="btn btn-sm">Enter Now</button></div>',
          '<div style="height:140px;width:100%;flex-shrink:0;border-bottom:1px solid var(--border-sub);"><canvas id="ob-stage-canvas" style="width:100%;height:100%;display:block;"></canvas></div>',
          '<div id="ob-feed" class="overlay-body no-scroll">' +
            st.obMsgs.map((m) => '<div class="bubble ' + (m.role === "user" ? "bubble-user" : "bubble-cali") + '">' + esc(m.text) + '</div>').join("") +
            (st.obBusy ? '<div class="thinking-bubble"><div class="thinking-bars"><span></span><span></span><span></span></div><span class="thinking-shimmer">Cali is thinking...</span></div>' : "") +
          '</div>',
          '<div class="flex gap-15 no-scroll" style="padding:0 14px 8px;overflow-x:auto;flex-shrink:0;">' +
            (canEnter
              ? '<button id="ob-enter-btn" type="button" class="btn btn-lg btn-primary w-full">Start Using Cali</button>'
              : chips.map((ch) => '<button type="button" class="btn btn-sm btn-soft shrink-0" data-ob-chip="' + esc(ch) + '">' + esc(ch) + '</button>').join("")) +
          '</div>',
          (!canEnter ? '<form id="ob-form" class="composer"><input id="ob-inp" type="text" class="inp" style="border-radius:999px;" placeholder="Reply to Cali..." autocomplete="off" /><button type="submit" class="btn btn-icon btn-primary shrink-0"><svg class="ic ic-sm" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>' : "")
        ].join("");

        const feed = $("ob-feed"); if (feed) feed.scrollTop = feed.scrollHeight;
        const finishOnboarding = async () => {
          try {
            const b = await window.CaliVault.initialize(st.obPass, { userName: st.obName, locationLabel: st.obCity || "My City", languagePref: st.obLang || "English", apiKey: st.obK0 });
            b.profile.languagePref = st.obLang || "English";
            b.self_model.style_notes = st.obTone || "Warm & concise";
            b.profile.prefs.visualStyle = st.visualStyle;
            b.profile.prefs.paletteId = st.paletteId;
            b.profile.prefs.colorMode = st.colorMode;
            await window.CaliVault.seal();
            st.hasVault = true; st.obPass = "";
            await onVaultUnlocked();
          } catch (err) { toast(err.message); }
        };
        if ($("ob-skip-now")) $("ob-skip-now").addEventListener("click", finishOnboarding);
        if ($("ob-enter-btn")) $("ob-enter-btn").addEventListener("click", finishOnboarding);

        const handleReply = async (val) => {
          const txt = String(val || "").trim(); if (!txt || st.obBusy) return;
          st.targetEnergy = 0.85; setTimeout(() => { st.targetEnergy = 0.16; }, 650);
          st.obMsgs.push({ role: "user", text: txt });
          if (st.obLiveMode) {
            st.obBusy = true; st.obChips = []; renderAuth();
            try {
              const turn = await window.CaliBrain.runLiveOnboardingTurn(st.obK0, st.obMsgs, txt);
              const ex = turn.extracted || {};
              if (ex.name) st.obName = String(ex.name).trim();
              if (ex.city) st.obCity = String(ex.city).trim();
              if (ex.language) {
                const l = String(ex.language).toLowerCase();
                st.obLang = l.includes("taglish") ? "Taglish" : ((l.includes("filipino") || l.includes("tagalog")) ? "Filipino" : "English");
              }
              if (ex.tone) st.obTone = String(ex.tone).trim();
              st.obMsgs.push({ role: "cali", text: String(turn.reply || "Got it!") });
              st.obChips = Array.isArray(turn.chips) ? turn.chips.slice(0, 3) : [];
              const userTurns = st.obMsgs.filter((m) => m.role === "user").length;
              if (turn.done || userTurns >= 4) st.obDone = true;
            } catch {
              st.obMsgs.push({ role: "cali", text: "Got it! We are all set — tap below to enter Cali." });
              st.obDone = true;
            } finally { st.obBusy = false; renderAuth(); }
          } else {
            if (st.obStage === 1) { st.obName = txt; st.obMsgs.push({ role: "cali", text: "Nice to meet you, " + txt + ". Which city are you in?" }); st.obStage = 2; }
            else if (st.obStage === 2) { st.obCity = txt === "Skip" ? "My City" : txt; st.obMsgs.push({ role: "cali", text: "Which language should I use? English, Filipino, or Taglish?" }); st.obStage = 3; }
            else if (st.obStage === 3) { const l = txt.toLowerCase(); st.obLang = l.includes("taglish") ? "Taglish" : ((l.includes("filipino") || l.includes("tagalog")) ? "Filipino" : "English"); st.obMsgs.push({ role: "cali", text: "How would you like me to talk with you day to day?" }); st.obStage = 4; }
            else { st.obTone = txt; st.obMsgs.push({ role: "cali", text: "All set, " + (st.obName || "friend") + "! Tap Start Using Cali below." }); st.obStage = 5; st.obDone = true; }
            renderAuth();
          }
        };
        root.querySelectorAll("[data-ob-chip]").forEach((b) => b.addEventListener("click", () => handleReply(b.getAttribute("data-ob-chip"))));
        if ($("ob-form")) $("ob-form").addEventListener("submit", (e) => { e.preventDefault(); handleReply($("ob-inp").value); });
      }
    }
  }

  function resetInterview() {
    st.obStage = 0; st.obName = ""; st.obLang = "English"; st.obPass = ""; st.obK0 = "";
    st.obMsgs = [
      { role: "cali", text: "Hi, I am Cali. I am here to help you stay organized, remember what matters, and look things up whenever you need." },
      { role: "cali", text: "Let us get acquainted first — what should I call you?" }
    ];
  }

  async function handleVaultFilePick(e) {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (parsed.format !== "cali-encrypted-vault") throw new Error("Not a valid Cali backup file.");
      st.importedEnv = parsed; st.authMode = "unlock"; renderAuth();
      toast("Backup loaded — enter your passcode to restore");
    } catch (err) { toast(err.message); }
    e.target.value = "";
  }

  async function triggerBiometricUnlock() {
    try { await window.CaliVault.unlockWithBiometric(); await onVaultUnlocked(); }
    catch (err) { toast(err.message || "Use your passcode to unlock"); }
  }

  function renderHome(b) {
    const tasks = b.workspace.tasks || [];
    const flowItems = tasks.filter((t) => t.kind !== "note");
    const noteItems = tasks.filter((t) => t.kind === "note");
    const jrnItems = b.workspace.journal_entries || [];
    const decs = b.workspace.pending_decisions || [];
    const activeJob = (b.workspace.research_jobs || []).find((j) => j.status === "IN_PROGRESS" || j.status === "WAITING_FOR_KEY_REFRESH");
    const isHorizon = st.visualStyle === "horizon";

    let wsHtml = "";
    if (st.homeTab === "tasks" || st.homeTab === "notes") {
      const list = st.homeTab === "tasks" ? flowItems : noteItems;
      const doneCnt = list.filter((t) => t.done).length;
      wsHtml = '<form id="ws-add-form" class="flex gap-15"><input id="ws-add-inp" class="inp inp-sm flex-1" placeholder="' + (st.homeTab === "tasks" ? "Add a reminder..." : "Jot down a note...") + '" /><button type="submit" class="btn btn-sm btn-primary shrink-0">Add</button>' + (doneCnt ? '<button id="btn-clear-done" type="button" class="btn btn-sm shrink-0">Clear Done</button>' : "") + '</form>';
      wsHtml += list.length ? list.map((t) => '<div class="row-item"><button type="button" data-tog-t="' + esc(t.id) + '" class="task-check-btn ' + (t.done ? "done" : "") + '" aria-label="Toggle task">' + (t.done ? "✓" : "") + '</button><div class="flex-1" style="font-size:12.5px;' + (t.done ? "text-decoration:line-through;opacity:0.5;" : "") + '">' + esc(t.text) + (t.due_at ? '<div class="text-mut" style="font-size:10px;">' + esc(t.due_at) + '</div>' : "") + '</div><button type="button" data-del-t="' + esc(t.id) + '" class="task-del-btn" aria-label="Delete task">&times;</button></div>').join("") : '<p class="sub-txt" style="padding:6px 2px;">All clear here.</p>';
    } else if (st.homeTab === "calendar" && !isPwa) {
      wsHtml = '<div class="flex justify-between items-center"><span class="sub-txt">Upcoming on your phone (7 days)</span><div class="flex gap-1"><button id="btn-cal-sync" type="button" class="btn btn-sm btn-soft">Sync</button><button id="btn-cal-add" type="button" class="btn btn-sm">+ Event</button></div></div>';
      wsHtml += st.calEvents.length ? st.calEvents.map((e) => '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:600;">' + esc(e.title) + '</div><div class="sub-txt">' + new Date(e.startMs).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + (e.location ? " • " + esc(e.location) : "") + '</div></div></div>').join("") : '<p class="sub-txt" style="padding:6px 2px;">Tap Sync to load upcoming calendar events.</p>';
    } else {
      if (st.privacy === "shared") {
        wsHtml = '<div style="padding:16px;text-align:center;"><div class="s-title">Private Journal Hidden</div><p class="sub-txt" style="margin-top:4px;">Switch back to Private mode above to read your entries.</p></div>';
      } else {
        wsHtml = '<form id="jrn-add-form" class="flex gap-15"><input id="jrn-add-inp" class="inp inp-sm flex-1" placeholder="Write a private reflection..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Save</button></form>';
        wsHtml += jrnItems.length ? jrnItems.slice(0, 8).map((j) => '<div class="card-sm stack" style="gap:4px;"><div class="flex justify-between text-mut" style="font-size:10px;"><span>' + new Date(j.timestamp).toLocaleDateString() + '</span><span class="text-acc">' + esc(j.mood || "Private") + '</span></div><div style="font-size:12.5px;font-weight:600;">' + esc(j.title || "Reflection") + '</div><p class="sub-txt">' + esc(j.raw_text) + '</p></div>').join("") : '<p class="sub-txt" style="padding:6px 2px;">Your private reflections stay locked on this device.</p>';
      }
    }

    const calamityHtml = st.calamity && st.calamity.active ? '<section class="card" style="border-color:rgba(251,191,36,0.4);background:rgba(251,191,36,0.1);"><div class="flex items-center justify-between gap-2"><div class="s-title truncate" style="color:var(--warn);">' + esc(st.calamity.headline) + '</div><button id="btn-calam-tog" type="button" class="btn btn-sm">' + (st.calamityOpen ? "Hide" : "Hotlines") + '</button></div>' + (st.calamityOpen ? '<div class="stack" style="margin-top:8px;">' + (st.calamity.guidelines || []).map((g) => '<div class="sub-txt">&bull; ' + esc(g) + '</div>').join("") + '<div class="flex wrap gap-15">' + (st.calamity.hotlines || []).map((hl) => '<button type="button" class="btn btn-sm" data-dial="' + esc(hl.num) + '">' + esc(hl.label) + '</button>').join("") + '</div></div>' : "") + '</section>' : "";
    const hb = b.workspace && b.workspace.proactive_card;
    const hbHtml = hb ? '<section class="accent-card stack" style="gap:8px;"><div class="flex items-start justify-between gap-2"><div class="flex-1"><div class="text-acc" style="font-size:0.68rem;font-weight:600;text-transform:uppercase;">Cali Proactive Note</div><div style="font-size:0.86rem;font-weight:600;">' + esc(hb.title) + '</div><p class="sub-txt" style="margin-top:2px;">' + esc(hb.body || "") + '</p></div></div><div class="flex gap-15">' + (hb.action_prompt ? '<button id="btn-hb-act" type="button" class="btn btn-sm btn-primary flex-1">' + esc(hb.action_label || "Open") + '</button>' : '') + '<button id="btn-hb-dismiss" type="button" class="btn btn-sm flex-1">Not Now</button></div></section>' : "";
    if (st.guestMode) { return '<div class="page-pad"><div class="guest-banner"><span><strong>Guest Mode Active</strong> &bull; Private vault isolated</span><button id="btn-exit-guest" type="button" class="btn btn-sm btn-primary shrink-0">Exit</button></div><section class="stage-box"><canvas id="stage-canvas"></canvas></section><div class="card stack" style="text-align:center;"><div class="s-title">Guest Sandbox</div><p class="sub-txt">Ask general questions by Chat or Voice. Personal memories, journal, vitals &amp; settings are locked.</p><div class="grid-2"><button id="btn-guest-chat" type="button" class="btn btn-primary">Open Chat</button><button id="btn-guest-voice" type="button" class="btn btn-soft">Open Voice</button></div></div></div>'; }
    const _hm = (b.profile && b.profile.prefs && b.profile.prefs.homeModules) || { showLiveMap: true, showMediaStrip: true, showQuickDock: true, showLivePulse: false };
    const _linkSt = window.CaliLink && window.CaliLink.isPaired() ? window.CaliLink.getPartnerStatusSummary() : null;
    const _linkCfg = b.workspace && b.workspace.cali_link;
    const _unreadMsg = _linkCfg && Array.isArray(_linkCfg.messages) ? _linkCfg.messages.find((m) => !m.read && m.fromId !== _linkCfg.myId) : null;
    const _msgKind = _unreadMsg && window.CaliLink.classifyIncomingPacket ? window.CaliLink.classifyIncomingPacket(_unreadMsg) : "message";
    const _msgCtaHtml = _unreadMsg ? (() => {
      if (_msgKind === "emergency") {
        return '<div class="grid-3"><button id="btn-lmsg-map" type="button" class="btn btn-sm btn-danger">Open Map</button><button id="btn-lmsg-reply" type="button" class="btn btn-sm btn-primary">Reply Now</button><button id="btn-lmsg-ok" type="button" class="btn btn-sm">Clear</button></div>';
      }
      if (_msgKind === "task") {
        return '<div class="grid-3"><button id="btn-lmsg-task" type="button" class="btn btn-sm btn-primary">Add Task</button><button id="btn-lmsg-sh" type="button" class="btn btn-sm btn-soft">Shared List</button><button id="btn-lmsg-ok" type="button" class="btn btn-sm">Dismiss</button></div>';
      }
      if (_msgKind === "note") {
        return '<div class="grid-3"><button id="btn-lmsg-note" type="button" class="btn btn-sm btn-primary">Save Note</button><button id="btn-lmsg-reply" type="button" class="btn btn-sm btn-soft">Reply</button><button id="btn-lmsg-ok" type="button" class="btn btn-sm">Got It</button></div>';
      }
      return '<div class="grid-2"><button id="btn-lmsg-reply" type="button" class="btn btn-sm btn-primary">Reply</button><button id="btn-lmsg-ok" type="button" class="btn btn-sm">Got It</button></div>';
    })() : "";
    const _partnerAddr = _linkSt ? ((_linkSt.exact_address && _linkSt.exact_address !== _linkSt.label) ? _linkSt.exact_address : ((_linkSt.place && _linkSt.place !== _linkSt.label) ? _linkSt.place : "")) : "";
    const _showMiniMap = Boolean(_linkSt && _hm.showLiveMap !== false && st.homeMapExpanded);
    const _myTrip = _linkCfg && _linkCfg.activeTrip;
    const _pTrip = _linkSt && _linkSt.trip;
    const _sosActive = Boolean(_linkCfg && _linkCfg.sosActive);
    const linkHomeHtml = _linkSt ? [
      '<section id="home-link-hero" class="home-hero-card" style="' + (_linkSt.state === "sos" || _sosActive ? "border-color:var(--danger);background:rgba(251,113,133,0.12);" : (_linkSt.disconnected ? "border-color:var(--warn);" : "")) + '">',
      '  <div class="flex items-center justify-between gap-2">',
      '    <div class="flex-1" style="min-width:0;"><div class="flex items-center gap-15"><span class="s-title truncate">' + esc(_linkSt.partnerName) + '</span><span class="pill ' + (_linkSt.state === "sos" ? "btn-danger" : (_linkSt.disconnected ? "pill-warn" : "pill-ok")) + '">' + esc(_linkSt.label) + '</span></div>',
      '    <div class="sub-txt truncate">' + esc([_partnerAddr, _linkSt.battery_pct !== null ? (_linkSt.battery_pct + "%") : "", typeof _linkSt.minsAgo === "number" ? (_linkSt.minsAgo === 0 ? "Just now" : (_linkSt.minsAgo + "m ago")) : ""].filter(Boolean).join(" • ") || "Connected") + '</div></div>',
      '    <div class="flex gap-1 shrink-0">' + (_hm.showLiveMap !== false ? '<button id="btn-home-map-tog" type="button" class="btn btn-sm">' + (st.homeMapExpanded ? "Hide Map" : "Map") + '</button>' : '') + '<button id="btn-link-open" type="button" class="btn btn-sm btn-soft">Open</button></div>',
      '  </div>',
      (_showMiniMap ? '<div class="mini-map-box"><canvas id="home-mini-map" style="width:100%;height:100%;display:block;"></canvas><div class="map-float-pill">' + esc(_myTrip ? ("To " + _myTrip.destination + (_myTrip.etaMin ? (" • " + _myTrip.etaMin + "m") : "")) : (_pTrip ? (_linkSt.partnerName + " -> " + _pTrip.destination) : "Live Encrypted Map")) + '</div><div class="map-float-btn flex gap-1"><button id="btn-home-map-fs" type="button" class="btn btn-sm" style="min-height:28px;padding:0 9px;background:rgba(10,10,16,0.82);color:#FFF;border:1px solid rgba(255,255,255,0.16);">Full</button><button id="btn-home-nav" type="button" class="btn btn-sm btn-primary" style="min-height:28px;padding:0 10px;">Navigate</button></div></div>' : ''),
      (_sosActive ? '<div class="card-sm flex items-center justify-between gap-2" style="border-color:var(--danger);background:rgba(251,113,133,0.18);"><span style="font-size:0.78rem;font-weight:600;color:var(--danger);">Emergency SOS Active</span><button id="btn-link-stop-sos" type="button" class="btn btn-sm btn-danger shrink-0">End Emergency SOS</button></div>' : ''),
      (_unreadMsg ? '<div class="card-sm stack" style="gap:6px;"><div class="text-acc" style="font-size:0.7rem;font-weight:600;">' + (_msgKind === "emergency" ? "EMERGENCY ALERT from " : "From ") + esc(_unreadMsg.from) + '</div><div style="font-size:0.82rem;">' + esc(_unreadMsg.text) + '</div>' + _msgCtaHtml + '</div>' : ''),
      '  <form id="home-link-msg-form" class="flex gap-15"><input id="home-link-msg-inp" class="inp inp-sm flex-1" placeholder="Quick note to ' + esc(_linkSt.partnerName) + '..." autocomplete="off" /><button type="submit" class="btn btn-sm btn-primary shrink-0">Send</button></form>',
      '  <div class="flex gap-15"><button id="btn-link-ping" type="button" class="btn btn-sm flex-1">Check In</button><button id="btn-link-sh" type="button" class="btn btn-sm btn-soft flex-1">Shared List (' + ((_linkCfg && Array.isArray(_linkCfg.sharedItems)) ? _linkCfg.sharedItems.filter((x) => !x.deleted && !x.done).length : 0) + ')</button>' + (!_sosActive ? '<button id="btn-link-sos" type="button" class="btn btn-sm btn-danger">SOS</button>' : '') + '</div>',
      '</section>'
    ].join("") : "";
    const _hlAlert = window.CaliBrain && window.CaliBrain.getActiveHealthAlert ? window.CaliBrain.getActiveHealthAlert() : null;
    const healthAlertHtml = _hlAlert ? '<section class="health-alert-card"><div class="flex items-center justify-between gap-2"><span class="text-acc" style="font-size:0.72rem;font-weight:600;text-transform:uppercase;">Live Pulse Notice</span><button id="btn-hl-alert-open" type="button" class="btn btn-sm btn-soft" style="min-height:26px;padding:0 9px;">Vitals</button></div><div style="font-size:0.84rem;font-weight:600;">' + esc(_hlAlert.title) + '</div><p class="sub-txt" style="font-size:0.76rem;">' + esc(_hlAlert.advice) + '</p></section>' : "";
    const decHtml = decs.length ? '<section class="accent-card flex items-center justify-between gap-2"><div class="flex-1"><div class="text-acc" style="font-size:10.5px;font-weight:600;">Suggestion (' + decs.length + ')</div><div style="font-size:12.5px;font-weight:600;" class="truncate">' + esc(decs[0].title) + '</div></div><div class="flex gap-1 shrink-0"><button id="btn-dec-ok" type="button" class="btn btn-sm btn-primary">Approve</button><button id="btn-dec-no" type="button" class="btn btn-sm">Skip</button></div></section>' : "";
    const resHtml = activeJob ? '<button id="btn-jump-res" type="button" class="card w-full flex items-center justify-between gap-2" style="text-align:left;"><div class="flex-1"><div class="text-acc" style="font-size:10.5px;font-weight:600;">Research in Progress</div><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(activeJob.topic) + '</div></div><div class="flex gap-1 shrink-0"><span class="btn btn-sm btn-soft">Open</span><span role="button" tabindex="0" class="btn btn-sm btn-danger" data-del-art="' + esc(a.id) + '">Delete</span></div></button>' : "";

    const stageMarkup = isHorizon
      ? '<div class="horizon-canvas-layer" id="stage-wrap"><canvas id="stage-canvas" style="width:100%;height:100%;display:block;"></canvas></div><div class="horizon-fade-overlay"></div><div class="horizon-spacer" id="horizon-tap"></div>'
      : '<div class="stage-box" id="stage-wrap"><canvas id="stage-canvas" style="width:100%;height:100%;display:block;"></canvas></div>';

    return [
      '<div class="home-wrap ' + (isHorizon ? "horizon-mode" : "") + '">',
      stageMarkup,
      '  <div class="home-content">',
      '    <section class="stack" style="text-align:center;gap:8px;">',
'      <button id="btn-wx-refresh" type="button" class="wx-pill"><svg class="ic ic-xs" viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg><span>' + esc(st.weather ? (st.weather.location + " • " + st.weather.temp + "°C " + st.weather.status) : ((b.profile.location && b.profile.location.label) || "Tap to check weather")) + '</span></button>',
'      <p class="home-voice-text" style="font-size:16px;font-weight:500;line-height:1.42;margin:0;padding:0 4px;">' + esc(st.greeting || ("Ready whenever you need me" + (b.profile.userName ? ", " + b.profile.userName : "") + ".")) + '</p>',
'    </section>',
(!isIos && !isPwa && (st.musicPlaying || st.musicEverActive) ? '<section class="media-card"><div class="flex items-center gap-2" style="min-width:0;"><div style="width:32px;height:32px;border-radius:10px;background:var(--pri-soft);color:var(--hi);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><svg class="ic ic-xs" viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div><div class="truncate"><div class="truncate" style="font-size:12.5px;font-weight:600;">' + esc(st.musicTrack || (st.musicPlaying ? "Now Playing" : "Audio Paused")) + '</div><div class="sub-txt truncate" style="font-size:10px;">' + esc(st.musicArtist ? (st.musicArtist + (st.musicVolPct !== null ? (" • " + st.musicVolPct + "%") : "")) : (st.musicPlaying ? "Enable Media Broadcast for song title" : (st.musicVolPct !== null ? ("Paused • Volume " + st.musicVolPct + "%") : "Tap to control audio"))) + '</div></div></div><div class="flex items-center gap-1 shrink-0"><button type="button" data-med="previous" class="btn btn-icon btn-sm" aria-label="Previous"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="18 19 8 12 18 5 18 19"/><line x1="6" y1="19" x2="6" y2="5"/></svg></button><button type="button" data-med="play_pause" class="btn btn-icon btn-primary" aria-label="' + (st.musicPlaying ? "Pause" : "Play") + '">' + (st.musicPlaying ? '<svg class="ic ic-xs" viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/></svg>' : '<svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="7 5 19 12 7 19 7 5"/></svg>') + '</button><button type="button" data-med="next" class="btn btn-icon btn-sm" aria-label="Next"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="6 5 16 12 6 19 6 5"/><line x1="18" y1="5" x2="18" y2="19"/></svg></button><button type="button" data-med="volume_down" class="btn btn-sm" style="padding:0 8px;">-</button><button type="button" data-med="volume_up" class="btn btn-sm" style="padding:0 8px;">+</button></div></section>' : ''),
      calamityHtml, linkHomeHtml, healthAlertHtml, hbHtml, decHtml,
      '    <section id="home-organizer-card" class="card stack">',
      '      <div class="seg-bar ' + (isPwa ? "grid-3" : "grid-4") + '">' + (isPwa ? [["tasks", "Tasks"], ["notes", "Notes"], ["journal", "Journal"]] : [["tasks", "Tasks"], ["notes", "Notes"], ["calendar", "Calendar"], ["journal", "Journal"]]).map(([k, lbl]) => '<button type="button" class="seg-btn ' + (st.homeTab === k ? "active" : "") + '" data-htab="' + k + '">' + lbl + '</button>').join("") + '</div>',
      '      <div class="stack" style="gap:8px;">' + wsHtml + '</div>',
      '    </section>',
            (_hm.showMediaStrip !== false ? '<section class="home-recess flex items-center justify-between gap-2"><div class="flex items-center gap-2 flex-1" style="min-width:0;"><svg class="ic ic-xs shrink-0" viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><div class="flex-1 truncate" style="font-size:0.78rem;font-weight:500;">' + esc((st.telemetry && st.telemetry.mediaTitle) || "Media Controller") + '</div></div><div class="flex gap-1 shrink-0"><button id="btn-hm-prev" type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;">Prev</button><button id="btn-hm-play" type="button" class="btn btn-sm btn-primary" style="min-height:28px;padding:0 10px;">Play/Pause</button><button id="btn-hm-next" type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;">Next</button></div></section>' : ''),
      (_hm.showLivePulse === true ? (() => {
        const _hs = window.CaliBrain && window.CaliBrain.getHealthSummary ? window.CaliBrain.getHealthSummary() : { hasData: false, latest: null };
        const _hl = _hs && _hs.latest;
        const _auto0 = (b.workspace && Array.isArray(b.workspace.automations)) ? b.workspace.automations.find((x) => x && x.enabled) : null;
        const _ev0 = Array.isArray(st.calEvents) && st.calEvents[0];
        const _th0 = (b.workspace && Array.isArray(b.workspace.chats)) ? b.workspace.chats[0] : null;
        return '<div class="home-sec-kicker">Live Pulse</div><section class="bento-2x2">' +
          '<button id="btn-bento-vitals" type="button" class="bento-tile"><div class="flex justify-between items-center"><span class="sub-txt" style="font-size:0.68rem;">Live Pulse</span><svg class="ic ic-xs text-acc" viewBox="0 0 24 24"><path d="M20.4 4.6a5.5 5.5 0 0 0-7.8 0L12 5.2l-.6-.6a5.5 5.5 0 0 0-7.8 7.8l.6.6L12 20.8l7.8-7.8.6-.6a5.5 5.5 0 0 0 0-7.8z"/></svg></div><div style="font-size:1.02rem;font-weight:600;">' + (_hl && _hl.hr !== null ? (_hl.hr + ' bpm') : 'Scan Pulse') + '</div><div class="sub-txt truncate" style="font-size:0.68rem;">' + (_hl ? ([_hl.spo2 !== null ? (_hl.spo2 + '% SpO2') : '', _hl.sleepMin !== null ? ((_hl.sleepMin / 60).toFixed(1) + 'h sleep') : ''].filter(Boolean).join(' • ') || 'Tap to scan or view') : 'Camera PPG &amp; Band 9') + '</div></button>' +
          '<button id="btn-bento-auto" type="button" class="bento-tile"><div class="flex justify-between items-center"><span class="sub-txt" style="font-size:0.68rem;">Hourly Tracker</span><svg class="ic ic-xs text-acc" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg></div><div class="truncate" style="font-size:0.82rem;font-weight:600;">' + esc(_auto0 ? _auto0.name : 'Set Tracker') + '</div><div class="sub-txt truncate" style="font-size:0.68rem;">' + esc(_auto0 && _auto0.lastSummary ? _auto0.lastSummary : 'No active sweep yet') + '</div></button>' +
          '<button id="btn-bento-brief" type="button" class="bento-tile"><div class="flex justify-between items-center"><span class="sub-txt" style="font-size:0.68rem;">Next Up</span><svg class="ic ic-xs text-acc" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></div><div class="truncate" style="font-size:0.82rem;font-weight:600;">' + esc(_ev0 ? _ev0.title : 'Schedule Clear') + '</div><div class="sub-txt truncate" style="font-size:0.68rem;">' + esc(st.weather ? (st.weather.temp + 'C ' + st.weather.status) : 'Check forecast') + '</div></button>' +
          '<button id="btn-bento-resume" type="button" class="bento-tile"><div class="flex justify-between items-center"><span class="sub-txt" style="font-size:0.68rem;">Jump Back In</span><svg class="ic ic-xs text-acc" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H8l-4 3V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/></svg></div><div class="truncate" style="font-size:0.82rem;font-weight:600;">' + esc(_th0 ? _th0.title : 'Start Chat') + '</div><div class="sub-txt truncate" style="font-size:0.68rem;">Resume conversation</div></button>' +
          '</section>';
      })() : ''),
      (_hm.showQuickDock !== false ? '<section class="quick-dock-4"><button id="btn-qd-cam" type="button" class="quick-dock-btn"><svg class="ic ic-xs" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/></svg><span>Camera</span></button><button id="btn-qd-ppg" type="button" class="quick-dock-btn"><svg class="ic ic-xs" viewBox="0 0 24 24"><path d="M20.4 4.6a5.5 5.5 0 0 0-7.8 0L12 5.2l-.6-.6a5.5 5.5 0 0 0-7.8 7.8l.6.6L12 20.8l7.8-7.8.6-.6a5.5 5.5 0 0 0 0-7.8z"/></svg><span>Pulse</span></button><button id="btn-qd-map" type="button" class="quick-dock-btn"><svg class="ic ic-xs" viewBox="0 0 24 24"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/></svg><span>Live Map</span></button><button id="btn-qd-lan" type="button" class="quick-dock-btn"><svg class="ic ic-xs" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg><span>Cameras</span></button></section>' : ''),
      resHtml,
      '  </div>',
      '</div>'
    ].join("");
  }

  function renderMemory(b) {
    const nodes = (b.memory_core && b.memory_core.nodes) || [];
    const rules = window.CaliBrain.getAllUserRules ? window.CaliBrain.getAllUserRules(b) : (b.memory_core.standing_rules || []);
    const sharedCnt = nodes.filter((n) => n.scope === "shared").length;
    if (!["core", "list", "rules", "sync"].includes(st.memTab)) st.memTab = "core";

    let body = "";
    if (st.memTab === "core") {
      body = [
        '<div class="whisper-core-full">',
        '  <canvas id="jarvis-core-canvas"></canvas>',
        '  <div class="core-top-bar">',
        '    <span class="core-pill-btn" style="pointer-events:none;">' + nodes.length + ' Memories</span>',
        '    <div class="flex gap-15">',
        '      <button id="btn-core-add" type="button" class="core-pill-btn">+ Add</button>',
        '      <button id="btn-tidy-mem" type="button" class="core-pill-btn">Tidy</button>',
        '    </div>',
        '  </div>',
        '  <div class="core-cat-bar"><button type="button" class="core-cat-chip active" data-core-cat="all">All</button><button type="button" class="core-cat-chip" data-core-cat="rules">Rules</button><button type="button" class="core-cat-chip" data-core-cat="people">People</button><button type="button" class="core-cat-chip" data-core-cat="goals">Goals</button><button type="button" class="core-cat-chip" data-core-cat="preferences">Prefs</button><button type="button" class="core-cat-chip" data-core-cat="routines">Routines</button><button type="button" class="core-cat-chip" data-core-cat="shared">Shared</button></div><button id="btn-core-reset" type="button" class="core-reset-btn">Reset</button>',
        '  <div class="core-zoom-stack">',
        '    <button id="btn-core-zin" type="button" class="core-ctrl-btn" aria-label="Zoom In">+</button>',
        '    <button id="btn-core-zout" type="button" class="core-ctrl-btn" aria-label="Zoom Out">&minus;</button>',
        '  </div>',
        '  <div id="core-node-sheet" class="core-node-sheet" aria-hidden="true"></div>',
        '</div>'
      ].join("");
    } else if (st.memTab === "list") {
      body = [
        '<div class="card stack">',
        '  <div class="flex justify-between items-center gap-2"><div><div class="s-title">Saved Memories</div><div class="sub-txt">Tap any memory to edit or forget</div></div><button id="btn-tidy-mem" type="button" class="btn btn-sm btn-soft shrink-0">Tidy Up</button></div>',
        '  <form id="mem-add-form" class="flex gap-15"><input id="mem-add-inp" class="inp inp-sm flex-1" placeholder="Teach Cali something new..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Save</button></form>',
        nodes.length ? nodes.slice(0, 40).map((n) => '<button type="button" data-open-node="' + esc(n.id) + '" class="row-item w-full" style="text-align:left;"><div class="flex-1"><div style="font-size:0.8rem;font-weight:500;" class="truncate">' + esc(n.value) + '</div><div class="text-mut" style="font-size:0.7rem;text-transform:capitalize;">' + esc(n.category || "personal") + '</div></div><span class="pill ' + (n.scope === "shared" ? "pill-ok" : "") + '">' + (n.scope === "shared" ? "Shared" : "Private") + '</span></button>').join("") : '<p class="sub-txt">Nothing saved yet. Chat with Cali or add a memory above.</p>',
        '</div>'
      ].join("");
    } else if (st.memTab === "rules") {
      body = [
        '<div class="card stack">',
        '  <div><div class="s-title">Mandatory Rules (' + rules.length + ')</div><div class="sub-txt">Cali strictly obeys these rules in every Chat, Voice, and Project build</div></div>',
        '  <form id="rule-add-form" class="flex gap-15"><input id="rule-add-inp" class="inp inp-sm flex-1" placeholder="e.g. Always keep answers under 3 bullets..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">+ Rule</button></form>',
        rules.length ? rules.map((r, idx) => '<div class="row-item"><div class="flex-1" style="font-size:0.8rem;font-weight:500;">' + esc(r) + '</div><button type="button" class="btn btn-sm btn-danger" data-del-rule="' + idx + '">Remove</button></div>').join("") : '<p class="sub-txt">No standing rules yet. Add your first rule above.</p>',
        '</div>'
      ].join("");
    } else {
      body = [
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><div><div class="s-title">Share With Other Cali Apps</div><div class="sub-txt">Private Journal always stays locked here</div></div><span class="pill pill-ok">' + sharedCnt + ' Shared</span></div>',
        (!isPwa ? '  <div class="grid-2"><button id="btn-br-sync" type="button" class="btn btn-sm">Sync Now</button><button id="btn-br-pull" type="button" class="btn btn-sm btn-soft">Check Updates</button></div>' : ''),
        '  <div class="flex gap-15"><input id="br-exp-pass" type="password" class="inp inp-sm flex-1" placeholder="Passcode for shared file" /><button id="btn-br-exp" type="button" class="btn btn-sm btn-primary shrink-0">Export</button></div>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="br-inc-keys" type="checkbox" /><span>Also include AI connection keys</span></label>',
        nodes.map((n) => '<div class="row-item"><div class="flex-1"><div style="font-size:0.8rem;font-weight:500;" class="truncate">' + esc(n.value) + '</div><div class="text-mut" style="font-size:0.68rem;text-transform:capitalize;">' + esc(n.category || "") + '</div></div><button type="button" data-tog-scope="' + esc(n.id) + '" class="btn btn-sm ' + (n.scope === "shared" ? "btn-ok" : "") + '">' + (n.scope === "shared" ? "Shared" : "Private") + '</button></div>').join(""),
        '</div>'
      ].join("");
    }
    return '<div class="page-pad"><div class="seg-bar grid-4">' + [["core", "Core"], ["list", "List"], ["rules", "Rules"], ["sync", "Shared"]].map(([k, l]) => '<button type="button" class="seg-btn ' + (st.memTab === k ? "active" : "") + '" data-mtab="' + k + '">' + l + '</button>').join("") + '</div>' + body + '</div>';
  }

  function renderCreate(b) {
    const arts = b.workspace.artifacts || [], jobs = b.workspace.research_jobs || [], skills = b.workspace.skills || [];
    let body = "";
    if (st.createTab === "projects") {
      body = '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">Build Something New</span><span class="text-acc" style="font-size:11px;">' + (st.cvSkill ? esc(st.cvSkill) : "Auto") + '</span></div><form id="st-build-form" class="flex gap-15"><input id="st-build-inp" class="inp inp-sm flex-1" placeholder="Describe a tool, page, or document..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Create</button></form></div>';
      body += arts.length ? arts.map((a) => '<button type="button" data-open-art="' + esc(a.id) + '" class="row-item w-full" style="text-align:left;"><div class="flex-1"><div style="font-size:13px;font-weight:600;" class="truncate">' + esc(a.title) + '</div><div class="sub-txt">' + new Date(a.updated_at || Date.now()).toLocaleDateString() + '</div></div><span class="btn btn-sm btn-soft">Open</span></button>').join("") : '<div class="card"><p class="sub-txt">No projects yet. Describe anything above or ask Cali in Chat.</p></div>';
    } else if (st.createTab === "research") {
      body = '<div class="card stack"><div class="s-title">Deep Research</div><p class="sub-txt">Cali checks multiple web sources and writes a cited summary in the background.</p><form id="res-start-form" class="flex gap-15"><input id="res-topic-inp" class="inp inp-sm flex-1" placeholder="What should Cali research?" /><button type="submit" class="btn btn-sm btn-primary shrink-0">Start</button></form></div>';
      body += jobs.length ? jobs.map((j) => {
        const done = (j.sub_questions || []).filter((q) => q.done).length, tot = (j.sub_questions || []).length;
        const friendlyStatus = j.status === "COMPLETED" ? "Ready" : (j.status === "CANCELED" ? "Stopped" : "Working");
        return '<div class="card stack" style="gap:8px;"><div class="flex justify-between items-center gap-2"><div class="s-title truncate">' + esc(j.topic) + '</div><span class="pill ' + (j.status === "COMPLETED" ? "pill-ok" : "pill-warn") + '">' + friendlyStatus + '</span></div><div class="sub-txt">' + (tot ? ("Sources checked: " + done + " of " + tot) : "Starting up...") + (j.summary ? (" — " + esc(j.summary)) : "") + '</div><div class="flex gap-15 wrap">' + (j.artifact_id ? '<button type="button" class="btn btn-sm btn-primary" data-open-art="' + esc(j.artifact_id) + '">Read Report</button>' : "") + (j.status !== "COMPLETED" && j.status !== "CANCELED" ? '<button type="button" class="btn btn-sm btn-soft" data-res-resume="' + esc(j.id) + '">Continue</button><button type="button" class="btn btn-sm btn-danger" data-res-cancel="' + esc(j.id) + '">Stop</button>' : "") + '</div></div>';
      }).join("") : '<div class="card"><p class="sub-txt">Start a Deep Research topic above and Cali will notify you when it finishes.</p></div>';
    } else {
      const subTabs = '<div class="seg-bar grid-3"><button type="button" class="seg-btn ' + (st.skillsTab === "installed" ? "active" : "") + '" data-sk-tab="installed">Added (' + skills.length + ')</button><button type="button" class="seg-btn ' + (st.skillsTab === "github" ? "active" : "") + '" data-sk-tab="github">Browse</button><button type="button" class="seg-btn ' + (st.skillsTab === "custom" ? "active" : "") + '" data-sk-tab="custom">Add Link</button></div>';
      const hq = String(st.helperQuery || "").trim().toLowerCase();
      const installedSlugs = new Set(skills.map((x) => String(x.slug || "").toLowerCase()));
      const installedUrls = new Set(skills.map((x) => String(x.sourceUrl || "").toLowerCase()));
      const installedNames = new Set(skills.map((x) => String(x.name || "").toLowerCase()));
      const isSkillAdded = (it) => installedSlugs.has(String(it.slug || "").toLowerCase()) || installedUrls.has(String(it.downloadUrl || "").toLowerCase()) || installedNames.has(String(it.name || "").toLowerCase());
      const searchBox = '<input id="helper-search-inp" class="inp inp-sm" value="' + esc(st.helperQuery || "") + '" placeholder="Search helpers by name or role..." />';
      if (st.skillsTab === "installed") {
        const filt = hq ? skills.filter((sk) => (sk.name + " " + (sk.description || "") + " " + (sk.division || "")).toLowerCase().includes(hq)) : skills;
        body = subTabs + '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">Specialist Helpers</span>' + ([/frontend/i, /ui[-_ ]?designer/i, /ux[-_ ]?architect/i, /reality[-_ ]?checker|code[-_ ]?review/i].every((rx) => skills.some((sk) => rx.test((sk.slug || "") + " " + (sk.name || "")))) ? '<button id="btn-sk-starter" type="button" class="btn btn-sm" disabled style="opacity:0.45;pointer-events:none;">Starter Pack Added ✓</button>' : '<button id="btn-sk-starter" type="button" class="btn btn-sm btn-primary">Add Starter Pack</button>') + '</div>' + searchBox + (filt.length ? filt.map((sk) => '<div class="row-item"><div class="flex-1"><div style="font-size:13px;font-weight:500;">' + esc(sk.name) + '</div><div class="sub-txt">' + esc(sk.description || sk.division) + '</div></div><div class="flex gap-1"><button type="button" class="btn btn-sm ' + (sk.pinned ? "btn-primary" : "") + '" data-sk-pin="' + esc(sk.slug) + '">' + (sk.pinned ? "Pinned" : "Pin") + '</button><button type="button" class="btn btn-sm btn-danger" data-sk-rm="' + esc(sk.slug) + '">Remove</button></div></div>').join("") : '<p class="sub-txt">' + (hq ? "No matching helpers found." : "Add specialist helpers to make Cali even sharper at web design, writing, and reviews.") + '</p>') + '</div>';
      } else if (st.skillsTab === "github") {
        const divs = ["engineering", "design", "testing", "product", "specialized"];
        const filtGh = hq ? st.ghItems.filter((it) => (it.name + " " + it.slug).toLowerCase().includes(hq)) : st.ghItems;
        body = subTabs + '<div class="card stack">' + searchBox + '<div class="flex wrap gap-15">' + divs.map((d) => '<button type="button" class="btn btn-sm ' + (st.ghDiv === d ? "btn-primary" : "") + '" data-gh-div="' + d + '" style="text-transform:capitalize;">' + d + '</button>').join("") + '</div>' + (st.ghLoading ? '<p class="sub-txt">Loading helpers...</p>' : (filtGh.length ? filtGh.map((it) => { const added = isSkillAdded(it); return '<div class="row-item"><div class="flex-1"><div style="font-size:12.5px;font-weight:500;" class="truncate">' + esc(it.name) + '</div></div>' + (added ? '<span class="pill pill-ok">Added ✓</span>' : '<button type="button" class="btn btn-sm btn-primary" data-gh-inst="' + esc(it.downloadUrl) + '" data-gh-name="' + esc(it.name) + '">Add</button>') + '</div>'; }).join("") : '<p class="sub-txt">No helpers match your search.</p>')) + '</div>';
      } else {
        body = subTabs + '<div class="card stack"><div class="s-title">Add Custom Helper</div><input id="sk-url-inp" class="inp inp-sm" placeholder="Paste helper link..." /><button id="btn-sk-url-go" type="button" class="btn btn-sm btn-primary w-full">Add Helper</button><label class="btn btn-sm w-full">Upload File<input id="sk-file-inp" type="file" accept=".md,.txt" class="hidden" /></label></div>';
      }
    }
    return '<div class="page-pad"><div class="seg-bar grid-3"><button type="button" class="seg-btn ' + (st.createTab === "projects" ? "active" : "") + '" data-ctab="projects">Projects</button><button type="button" class="seg-btn ' + (st.createTab === "research" ? "active" : "") + '" data-ctab="research">Research</button><button type="button" class="seg-btn ' + (st.createTab === "helpers" ? "active" : "") + '" data-ctab="helpers">Helpers</button></div>' + body + '</div>';
  }

  function renderSettings(b) {
    const p = b.profile.prefs || {}, shield = p.privacyShieldMode || "off";
    let body = "";
    if (st.setTab === "look") {
      body = [
        '<div class="card stack">',
        '  <div><div class="s-title">Theme &amp; Colors</div><div class="sub-txt">Dark or Light mode stays locked when you switch accent colors</div></div>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Theme Mode</span><div class="seg-bar grid-2">' + [["dark", "Dark Mode"], ["light", "Light Mode"]].map(([k, lbl]) => '<button type="button" class="seg-btn ' + (st.colorMode === k ? "active" : "") + '" data-cmode="' + k + '">' + lbl + '</button>').join("") + '</div></div>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Accent Color (' + esc(getPalette().name) + ')</span><div class="flex gap-2 wrap" style="padding:4px 2px;">' + ACCENT_PALETTES.map((pal) => { const sw = st.colorMode === "light" ? pal.light.pri : pal.dark.pri; return '<button type="button" class="swatch-btn ' + (st.paletteId === pal.id ? "active" : "") + '" data-pal="' + pal.id + '" aria-label="' + esc(pal.name) + '" title="' + esc(pal.name) + '" style="background:' + sw + ';"></button>'; }).join("") + '</div></div>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Living Animation</span><div class="seg-bar grid-4">' + [["ferrofluid", "Ferrofluid"], ["chladni", "Wave"], ["horizon", "Horizon"], ["calicore", "Cali Core"]].map(([k, lbl]) => '<button type="button" class="seg-btn ' + (st.visualStyle === k ? "active" : "") + '" data-vstyle="' + k + '">' + lbl + '</button>').join("") + '</div></div>',
        '</div>',
        '<div class="card stack">',
        '  <div><div class="s-title">Accessibility</div><div class="sub-txt">Comfort &amp; readability across your phone</div></div>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Text Size</span><div class="seg-bar grid-3">' + [["normal", "Normal"], ["large", "Large"], ["xl", "Extra Large"]].map(([k, l]) => '<button type="button" class="seg-btn ' + ((p.textScale || "normal") === k ? "active" : "") + '" data-tscale="' + k + '">' + l + '</button>').join("") + '</div></div>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Reduce Motion</span><div class="seg-bar grid-3">' + [["auto", "Auto"], ["on", "On"], ["off", "Off"]].map(([k, l]) => '<button type="button" class="seg-btn ' + ((p.reducedMotion || "auto") === k ? "active" : "") + '" data-rmotion="' + k + '">' + l + '</button>').join("") + '</div></div>',
        (!isPwa && !isIos ? '<div class="flex justify-between items-center" style="padding-top:4px;"><div><div class="s-title">Lock Screen Control Bar</div><div class="sub-txt">Stays on Lock Screen even when Cali is closed</div></div><button id="btn-lock-bar-tog" type="button" class="btn btn-sm ' + (p.lockDeckEnabled !== false ? "btn-primary" : "") + '">' + (p.lockDeckEnabled !== false ? "On" : "Off") + '</button></div>' : '') + '  <div class="stack" style="gap:6px;padding-top:8px;border-top:1px solid var(--border-sub);"><div class="s-title">Customize Home Dashboard</div>',
'    <div class="flex justify-between items-center"><span class="sub-txt">Show Live Pulse (below Media)</span><button type="button" data-hmod="showLivePulse" class="btn btn-sm ' + (p.homeModules && p.homeModules.showLivePulse ? "btn-primary" : "") + '">' + (p.homeModules && p.homeModules.showLivePulse ? "On" : "Off") + '</button></div>',
'    <div class="flex justify-between items-center"><span class="sub-txt">Show Live Mini-Map in Cali Link</span><button type="button" data-hmod="showLiveMap" class="btn btn-sm ' + (!p.homeModules || p.homeModules.showLiveMap !== false ? "btn-primary" : "") + '">' + (!p.homeModules || p.homeModules.showLiveMap !== false ? "On" : "Off") + '</button></div>',
'    <div class="flex justify-between items-center"><span class="sub-txt">Show Media Player Strip</span><button type="button" data-hmod="showMediaStrip" class="btn btn-sm ' + (!p.homeModules || p.homeModules.showMediaStrip !== false ? "btn-primary" : "") + '">' + (!p.homeModules || p.homeModules.showMediaStrip !== false ? "On" : "Off") + '</button></div>',
'    <div class="flex justify-between items-center"><span class="sub-txt">Show Quick Launch Dock</span><button type="button" data-hmod="showQuickDock" class="btn btn-sm ' + (!p.homeModules || p.homeModules.showQuickDock !== false ? "btn-primary" : "") + '">' + (!p.homeModules || p.homeModules.showQuickDock !== false ? "On" : "Off") + '</button></div>',
'  </div>',
        '<div class="flex justify-between items-center" style="padding-top:4px;"><div><div class="s-title">High Contrast</div><div class="sub-txt">Sharper borders &amp; brighter secondary text</div></div><button id="btn-hc-tog" type="button" class="btn btn-sm ' + (p.highContrast ? "btn-primary" : "") + '">' + (p.highContrast ? "On" : "Off") + '</button></div>',
        '</div>'
      ].join("");
    } else if (st.setTab === "ai") {
      const mod = b.profile.models || {}, ep = b.keys.emergencyProvider || {}, loc = b.keys.localLlm || {};
      const chatOpts = (mod.availableChat || []).map((m) => m.id), voiceOpts = (mod.availableVoice || []).map((m) => m.id);
      const mkOpts = (list, cur, allowAuto) => (allowAuto ? '<option value="">Automatic (Recommended)</option>' : "") + Array.from(new Set([cur, ...list].filter(Boolean))).map((id) => '<option value="' + esc(id) + '" ' + (id === cur ? "selected" : "") + '>' + esc(id) + '</option>').join("");
      body = [
        '<div class="card stack">',
        '  <div><div class="s-title">Preferred Language</div><div class="sub-txt">Used across Voice, Chat, Camera &amp; Greetings</div></div>',
        '  <button id="btn-pick-lang" type="button" class="select-btn"><span>' + esc(b.profile.languagePref || "English") + '</span><span>▾</span></button>',
        '</div>',
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><div><div class="s-title">AI Connection</div><div class="sub-txt">Primary key handles live replies; backup keys handle background tasks</div></div><button id="btn-key-vis" type="button" class="btn btn-sm">' + (st.showKeys ? "Hide" : "Show") + '</button></div>',
        '  <div class="flex gap-15"><input id="inp-k0" type="text" autocomplete="off" data-1p-ignore="true" class="inp inp-sm flex-1 ' + (st.showKeys ? "" : "secret-masked") + '" value="' + esc(b.keys.K0 || "") + '" placeholder="Paste your primary AI key..." /><button id="btn-save-k0" type="button" class="btn btn-sm btn-primary shrink-0">Save</button></div>',
        (b.keys.pool || []).map((wk, idx) => '<div class="row-item"><span class="truncate" style="font-size:0.75rem;">Backup Key ' + (idx + 1) + ": " + esc(maskKey(wk)) + '</span><button type="button" class="btn btn-sm btn-danger" data-rm-wk="' + idx + '">Remove</button></div>').join(""),
        '  <div class="flex gap-15"><input id="inp-new-wk" type="text" autocomplete="off" data-1p-ignore="true" class="inp inp-sm flex-1 secret-masked" placeholder="Optional backup key..." /><button id="btn-add-wk" type="button" class="btn btn-sm shrink-0">+ Add</button></div>',
        '  <button id="btn-det-free" type="button" class="btn btn-sm btn-soft w-full">Refresh Connection Automatically</button>',
        '</div>',
        '<div class="card stack">',
        '  <button id="btn-adv-ai" type="button" class="flex justify-between items-center w-full" style="min-height:40px;"><span class="s-title">Advanced AI Settings</span><span class="text-acc" style="font-size:0.76rem;">' + (st.showAdvAi ? "Hide" : "Show") + '</span></button>',
        st.showAdvAi ? [
          '  <label class="stack" style="gap:3px;"><span class="sub-txt">Everyday Chat</span><select id="sel-chat-p" class="inp inp-sm">' + mkOpts(chatOpts, mod.chatPrimary, false) + '</select></label>',
          '  <label class="stack" style="gap:3px;"><span class="sub-txt">Backup Chat</span><select id="sel-chat-s" class="inp inp-sm">' + mkOpts(chatOpts, mod.chatSecondary, true) + '</select></label>',
          '  <label class="stack" style="gap:3px;"><span class="sub-txt">Project Builder</span><select id="sel-coder-p" class="inp inp-sm">' + mkOpts(chatOpts, mod.coderPrimary, true) + '</select></label>',
          '  <label class="flex items-center gap-15 sub-txt"><input id="chk-2pass" type="checkbox" ' + (mod.coderTwoPass !== false ? "checked" : "") + ' /><span>Double-check pages before showing</span></label>',
          '  <label class="stack" style="gap:3px;"><span class="sub-txt">Live Voice</span><select id="sel-voice-p" class="inp inp-sm">' + mkOpts(voiceOpts, mod.voicePrimary, false) + '</select></label>',
          '  <div class="flex justify-between items-center" style="padding-top:8px;border-top:1px solid var(--border-sub);"><span class="s-title">Extra Backup Provider</span><label class="flex items-center gap-1 sub-txt"><input id="ep-en" type="checkbox" ' + (ep.enabled ? "checked" : "") + ' /><span>On</span></label></div>',
          '  <input id="ep-url" class="inp inp-sm" value="' + esc(ep.baseUrl || "") + '" placeholder="Server address" />',
          '  <div class="grid-2"><input id="ep-key" type="' + (st.showKeys ? "text" : "password") + '" class="inp inp-sm" value="' + esc(ep.apiKey || "") + '" placeholder="Key" /><input id="ep-mod" class="inp inp-sm" value="' + esc(ep.model || "") + '" placeholder="Model" /></div>',
          (!isPwa ? '  <div class="flex justify-between items-center" style="padding-top:8px;border-top:1px solid var(--border-sub);"><span class="s-title">Offline Home AI</span><label class="flex items-center gap-1 sub-txt"><input id="loc-en" type="checkbox" ' + (loc.enabled ? "checked" : "") + ' /><span>On</span></label></div>' : ''),
          (!isPwa ? '  <div class="grid-2"><input id="loc-url" class="inp inp-sm" value="' + esc(loc.baseUrl || "") + '" placeholder="Local AI Server URL" /><input id="loc-mod" class="inp inp-sm" value="' + esc(loc.model || "") + '" placeholder="Local name" /></div>' : ''),
          (!isPwa ? '  <label class="flex items-center gap-15 sub-txt"><input id="loc-pref" type="checkbox" ' + (loc.preferOffline ? "checked" : "") + ' /><span>Use Offline Home AI first</span></label>' : ''),
          (!isPwa ? '  <div class="grid-2"><button id="btn-save-prov" type="button" class="btn btn-sm btn-primary">Save</button><button id="btn-test-loc" type="button" class="btn btn-sm">Test Offline AI</button></div>' : '  <button id="btn-save-prov" type="button" class="btn btn-sm btn-primary w-full">Save Backup Provider</button>')
        ].join("") : '<p class="sub-txt">Tap Show to customize specific models or backup servers.</p>',
        '</div>'
      ].join("");
    } else if (st.setTab === "devices") {
      const _camCardHtml = '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Home Cameras (Tapo / ONVIF)</div><div class="sub-txt">' + (((b.workspace && b.workspace.cameras) || []).length ? (((b.workspace.cameras || []).length) + " camera(s) paired locally on Wi-Fi") : "Connect TP-Link Tapo C200 directly (zero PC required)") + '</div></div><button id="btn-open-tapo" type="button" class="btn btn-sm btn-primary shrink-0">' + (((b.workspace && b.workspace.cameras) || []).length ? "View" : "Add") + '</button></div></div>';
      const saved = b.workspace.lanDevices || [], live = st.lanDevices || [], merged = [...saved];
      live.forEach((d) => { if (!merged.some((x) => x.ip === d.ip)) merged.push(d); });
      const flows = b.workspace.flows || [], watchers = b.workspace.watchers || [];
      const trigList = [{ value: "wifi_ssid", label: "I connect to a Wi-Fi network" }, { value: "battery_below", label: "My battery drops below %" }, { value: "geofence", label: "I arrive at my current place" }, { value: "nfc_tag", label: "I tap an NFC sticker" }, { value: "manual", label: "Only when I tap Run" }];
      const actList = [{ value: "stealth_quiet", label: "Turn on Dim Night Mode" }, { value: "wake_lan", label: "Wake up my home computer" }, { value: "open_voice", label: "Start a Voice Chat" }, { value: "open_sight", label: "Open Camera Guide" }, { value: "media_play_pause", label: "Play or pause music" }, { value: "set_alarm", label: "Set a morning alarm" }, { value: "launch_app", label: "Open an installed app" }, { value: "lan_control", label: "Trigger Home Device button" }, { value: "toggle_torch", label: "Toggle Flashlight (on / off)" }, { value: "set_volume", label: "Set Media Volume %" }, { value: "open_settings", label: "Open Phone Settings (wifi / bluetooth)" }, { value: "webhook", label: "Call custom Webhook URL" }, { value: "cali_prompt", label: "Ask Cali to run a prompt" }];
      body = [
        '<div class="card stack"><div class="flex justify-between items-center"><div><div class="s-title">Home Devices</div><div class="sub-txt">' + esc((st.lanWifi && st.lanWifi.ssid) ? ("Connected to " + st.lanWifi.ssid) : "Find computers & smart devices on Wi-Fi") + '</div></div><button id="btn-lan-scan" type="button" class="btn btn-sm btn-primary">' + (st.lanScanning ? "Scanning..." : "Scan") + '</button></div>' + (merged.length ? merged.map((d) => '<button type="button" data-open-lan="' + esc(d.ip) + '" class="row-item w-full" style="text-align:left;"><div class="flex-1"><div style="font-size:0.82rem;font-weight:500;" class="truncate">' + esc(d.name || d.ip) + '</div><div class="sub-txt">' + esc(d.ip) + '</div></div><span class="btn btn-sm btn-soft">Control</span></button>').join("") : '<p class="sub-txt">Tap Scan to find computers, TVs, and smart lights on your Wi-Fi.</p>') + '</div>',
        '<div class="card stack"><div><div class="s-title">Automatic Routines</div><div class="sub-txt">Run helpful actions automatically</div></div><div class="flex wrap gap-15"><button type="button" class="btn btn-sm btn-soft" data-rt-preset="bedtime">+ Bedtime</button><button type="button" class="btn btn-sm btn-soft" data-rt-preset="lowbatt">+ Low Battery</button><button type="button" class="btn btn-sm btn-soft" data-rt-preset="morning">+ Morning Voice</button></div><input id="fl-name" class="inp inp-sm" placeholder="Routine name (e.g. Bedtime)" /><button id="btn-pick-trig" type="button" class="select-btn"><span>' + esc((trigList.find((x) => x.value === st.rtTrig) || trigList[0]).label) + '</span><span>▾</span></button><input id="fl-tval" class="inp inp-sm" placeholder="Wi-Fi name or battery % (e.g. 20)" /><button id="btn-pick-act" type="button" class="select-btn"><span>' + esc((actList.find((x) => x.value === st.rtAct) || actList[0]).label) + '</span><span>▾</span></button><input id="fl-aval" class="inp inp-sm" placeholder="Optional detail (e.g. 07:00)" /><div class="grid-2"><button id="btn-fl-gps" type="button" class="btn btn-sm">Use Current Spot</button><button id="btn-fl-add" type="button" class="btn btn-sm btn-primary">Save Routine</button></div>' + flows.map((f) => '<div class="card-sm stack" style="gap:8px;"><div class="flex items-center justify-between gap-2"><div class="flex-1" style="min-width:0;"><div style="font-size:0.82rem;font-weight:600;" class="truncate">' + esc(f.name) + '</div><div class="sub-txt truncate" style="font-size:0.7rem;">' + esc(f.triggerType || "manual") + (f.triggerValue ? (" (" + esc(f.triggerValue) + ")") : "") + " &rarr; " + esc(f.actionType || "") + '</div></div><button type="button" data-fl-tog="' + esc(f.id) + '" class="btn btn-sm ' + (f.enabled ? "btn-primary" : "") + '">' + (f.enabled ? "On" : "Off") + '</button></div><div class="flex gap-15"><button type="button" data-fl-run="' + esc(f.id) + '" class="btn btn-sm btn-soft flex-1">Run</button><button type="button" data-fl-edit="' + esc(f.id) + '" class="btn btn-sm flex-1">Edit</button><button type="button" data-fl-del="' + esc(f.id) + '" class="btn btn-sm btn-danger">Delete</button></div></div>').join("") + '</div>',
        '<div class="card stack"><div class="flex justify-between items-center"><span class="s-title">Web Page Alerts</span><label class="flex items-center gap-1 sub-txt"><input id="wbg-en" type="checkbox" ' + (b.workspace.watcherBgEnabled ? "checked" : "") + ' /><span>Auto-Check</span></label></div><div class="flex gap-15"><input id="w-url" class="inp inp-sm flex-1" placeholder="Webpage URL to track" /><button id="btn-w-add" type="button" class="btn btn-sm btn-primary shrink-0">+ Track</button></div>' + watchers.map((w) => '<div class="row-item"><div class="flex-1"><div style="font-size:0.8rem;font-weight:500;" class="truncate">' + esc(w.name) + '</div><div class="sub-txt truncate">' + esc(w.lastDiffSummary) + '</div></div><div class="flex gap-1"><button type="button" data-w-chk="' + esc(w.id) + '" class="btn btn-sm ' + (w.changed ? "btn-primary" : "") + '">Check</button><button type="button" data-w-del="' + esc(w.id) + '" class="btn btn-sm btn-danger">&times;</button></div></div>').join("") + '</div>',
        '<div class="card stack"><div class="s-title">Contacts &amp; Quick Alarm</div><div class="flex gap-15"><input id="cnt-q" class="inp inp-sm flex-1" placeholder="Search phone contacts..." /><button id="btn-cnt-go" type="button" class="btn btn-sm btn-soft">Find</button><button id="btn-quick-alarm" type="button" class="btn btn-sm">7:00 AM</button></div>' + st.contacts.map((c) => '<div class="row-item"><div class="flex-1"><div style="font-size:0.8rem;font-weight:500;">' + esc(c.name) + '</div><div class="sub-txt">' + esc(c.phone) + '</div></div><div class="flex gap-1"><button type="button" class="btn btn-sm btn-soft" data-dial="' + esc(c.phone) + '">Call</button><button type="button" class="btn btn-sm" data-sms="' + esc(c.phone) + '">Text</button></div></div>').join("") + '</div>'
      ].join("");
    } else {
      const iosCard = (isIos && !isPwa) ? [
        '<div class="card stack"><div class="flex justify-between items-center"><div><div class="s-title">iPhone 7-Day Refresh</div><div class="sub-txt">Reminds on Day 5 &amp; 6 • 1-tap Wi-Fi refresh</div></div><span class="pill pill-ok">' + (st.iosRefresh ? (st.iosRefresh.daysRemaining + "d left") : "Active") + '</span></div><div class="grid-2"><button id="btn-ios-refresh" type="button" class="btn btn-sm btn-primary">Refresh App Signing</button><button id="btn-ios-mark" type="button" class="btn btn-sm">Reset Timer</button></div></div>'
      ].join("") : "";
      body = [
        iosCard,
        '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Cali Link (Paired Partner)</div><div class="sub-txt">' + (window.CaliLink && window.CaliLink.isPaired() ? ("Connected with " + esc((b.workspace.cali_link && b.workspace.cali_link.partnerName) || "Partner") + " • E2EE") : "Encrypted Cali-to-Cali messaging, live presence &amp; shared list") + '</div></div><button id="btn-open-cali-link" type="button" class="btn btn-sm btn-primary shrink-0">' + (window.CaliLink && window.CaliLink.isPaired() ? "Open" : "Set Up") + '</button></div></div>',
        '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Automations &amp; Trackers</div><div class="sub-txt">' + ((b.workspace && Array.isArray(b.workspace.automations)) ? (b.workspace.automations.filter((x) => x && x.enabled).length + " active recurring tracker(s)") : "Hourly news, weather &amp; partner checks") + '</div></div><button id="btn-open-automations" type="button" class="btn btn-sm btn-primary shrink-0">Manage</button></div></div>',
        '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Smartwatch Health</div><div class="sub-txt">' + (window.CaliBrain && window.CaliBrain.getHealthSummary && window.CaliBrain.getHealthSummary().hasData ? esc(window.CaliBrain.getHealthSummary().brief) : "Sync Band / Watch biometrics privately") + '</div></div><button id="btn-open-health" type="button" class="btn btn-sm btn-soft shrink-0">Open</button></div></div>',
        '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Voiceprint Access Control</div><div class="sub-txt">' + ((b.profile && b.profile.voiceprints && b.profile.voiceprints.enabled) ? ("Active &bull; Owner" + (b.profile.voiceprints.partner ? (" + " + esc(b.profile.voiceprints.partner.name || "Partner")) : "")) : "Recognize Owner &amp; Partner; block strangers") + '</div></div><button id="btn-open-voiceprint" type="button" class="btn btn-sm btn-primary shrink-0">Configure</button></div></div>',
        '<div class="card stack"><div class="flex justify-between items-center gap-2"><div><div class="s-title">Personal Voice &amp; Taglish Dictionary</div><div class="sub-txt">' + ((b.profile && Array.isArray(b.profile.dictionary)) ? (b.profile.dictionary.length + " saved name(s) &amp; local term(s)") : "Teach exact names, places &amp; Taglish") + '</div></div><button id="btn-open-dict" type="button" class="btn btn-sm btn-soft shrink-0">Open</button></div></div>',
        '<div class="card stack"><div class="s-title">Voice &amp; Privacy Shields</div><div class="flex justify-between items-center"><div><div style="font-size:0.82rem;font-weight:500;">Ambient Whisper Mode</div><div class="sub-txt">Lowers playback volume when you whisper</div></div><button id="btn-tog-whisper" type="button" class="btn btn-sm ' + (p.whisperMode !== false ? "btn-primary" : "") + '">' + (p.whisperMode !== false ? "On" : "Off") + '</button></div><div class="flex justify-between items-center"><div><div style="font-size:0.82rem;font-weight:500;">In-App &quot;Hey Cali&quot; Wake</div><div class="sub-txt">Hands-free voice trigger while Cali is open</div></div><button id="btn-tog-wake" type="button" class="btn btn-sm ' + (p.wakeWordEnabled ? "btn-primary" : "") + '">' + (p.wakeWordEnabled ? "On" : "Off") + '</button></div><div class="flex justify-between items-center"><div><div style="font-size:0.82rem;font-weight:500;">Outbound Secret Shield</div><div class="sub-txt">Masks API keys, OTPs &amp; cards before cloud AI</div></div><button id="btn-tog-redact" type="button" class="btn btn-sm ' + (p.redactionShield !== false ? "btn-primary" : "") + '">' + (p.redactionShield !== false ? "On" : "Off") + '</button></div><button id="btn-enter-guest" type="button" class="btn btn-sm btn-soft w-full">Enter 1-Tap Guest Mode</button></div>',
        '<div class="card stack"><div class="flex justify-between items-center"><div><div class="s-title">Cloud Sync (Android &harr; iPhone)</div><div class="sub-txt">Syncs your encrypted backup across devices</div></div></div><input id="gs-tok" type="text" autocomplete="off" data-1p-ignore="true" class="inp inp-sm secret-masked" value="' + esc((b.keys.gistSync && b.keys.gistSync.token) || "") + '" placeholder="Cloud Sync Token" /><input id="gs-id" class="inp inp-sm" value="' + esc((b.keys.gistSync && b.keys.gistSync.gistId) || "") + '" placeholder="Sync Slot ID (auto-filled after first upload)" /><div class="grid-2"><button id="btn-gist-push" type="button" class="btn btn-sm btn-primary">Upload Sync</button><button id="btn-gist-pull" type="button" class="btn btn-sm btn-soft">Pull Sync</button></div></div>',
        '<div class="card stack"><div class="flex justify-between items-center"><div><div class="s-title">Private Backup</div><div class="sub-txt">Encrypted locally on your device</div></div><span class="pill pill-ok">Protected</span></div><div class="grid-2"><label class="btn btn-primary">Restore Backup<input id="inp-v-import" type="file" accept=".json" class="hidden" /></label><button id="btn-v-export" type="button" class="btn">Save Backup</button></div><div class="grid-2"><label class="btn btn-sm">Compare Backup<input id="inp-v-diff" type="file" accept=".json" class="hidden" /></label><button id="btn-v-rot" type="button" class="btn btn-sm">Change Passcode</button></div></div>',
        '<div class="card stack">' + (!isPwa ? '<div class="flex justify-between items-center"><div><div class="s-title">Fingerprint / Face ID</div><div class="sub-txt">Unlock Cali instantly</div></div><button id="btn-v-bio" type="button" class="btn btn-sm ' + (p.biometricEnabled ? "btn-primary" : "") + '">' + (p.biometricEnabled ? "On" : "Turn On") + '</button></div>' : '<div class="sub-txt">Tip: Save your passcode in Passwords for 1-tap Face ID unlock.</div>') + (!isIos && !isPwa ? '<div class="stack" style="padding-top:8px;border-top:1px solid var(--border-sub);gap:6px;"><div class="flex justify-between items-center"><span class="s-title">Block Screenshots</span><span class="text-acc" style="font-size:0.75rem;text-transform:capitalize;">' + esc(shield) + '</span></div><div class="seg-bar grid-3">' + [["off", "Allow"], ["sensitive", "Journal Only"], ["always", "Always"]].map(([m, l]) => '<button type="button" class="seg-btn ' + (shield === m ? "active" : "") + '" data-sh="' + m + '">' + l + '</button>').join("") + '</div></div>' : '') + '<div class="grid-2" style="padding-top:6px;"><button id="btn-hb-now" type="button" class="btn btn-sm btn-soft">Run Heartbeat Check</button><button id="btn-diag-copy" type="button" class="btn btn-sm">Copy Diagnostics</button></div><div class="grid-2" style="padding-top:6px;"><button id="btn-v-lock" type="button" class="btn btn-sm btn-danger">Lock Cali</button><button id="btn-v-onboard" type="button" class="btn btn-sm btn-soft">Replay Intro</button></div>' + (!isPwa ? '<div class="stack" style="gap:4px;padding-top:8px;border-top:1px solid var(--border-sub);"><span class="sub-txt">In-App Update Server URL</span><div class="flex gap-15"><input id="inp-ota-url" class="inp inp-sm flex-1" value="' + esc((p.otaBaseUrl) || "") + '" placeholder="https://update-server" /><button id="btn-save-ota-url" type="button" class="btn btn-sm shrink-0">Save</button></div><span class="sub-txt" style="margin-top:6px;">Release Source (owner/repo)</span><div class="flex gap-15"><input id="inp-rel-repo" class="inp inp-sm flex-1" value="' + esc((p.releaseRepo) || "") + '" placeholder="owner/repo (auto-detected)" /><button id="btn-save-rel-repo" type="button" class="btn btn-sm shrink-0">Save</button></div></div>' : '') + '<div class="flex justify-between items-center" style="padding-top:8px;border-top:1px solid var(--border-sub);"><span class="sub-txt">Cali v1.7.7 • ' + (isPwa ? "Web App" : (isIos ? "iOS App" : "Android App")) + '</span>' + (!isPwa ? '<button id="btn-upd-chk" type="button" class="btn btn-sm btn-soft">Check Updates</button>' : '') + '</div></div>'
      ].join("");
    }
    const setTabs = isPwa ? [["look", "Look"], ["ai", "AI"], ["privacy", "Privacy"]] : [["look", "Look"], ["ai", "AI"], ["devices", "Devices"], ["privacy", "Privacy"]];
    return '<div class="page-pad"><div class="seg-bar ' + (isPwa ? "grid-3" : "grid-4") + '">' + setTabs.map(([k, l]) => '<button type="button" class="seg-btn ' + (st.setTab === k ? "active" : "") + '" data-stab="' + k + '">' + l + '</button>').join("") + '</div>' + body + '</div>';
  }

  function render() { if (window.CaliLiveMap && window.CaliLiveMap.destroyMiniMap) window.CaliLiveMap.destroyMiniMap();
    applyThemeTokens();
    renderAuth();
    const b = window.CaliVault.getBrain(); if (!b) return;
    if ($("hdr-sub")) $("hdr-sub").textContent = "";
    $("lbl-privacy").textContent = st.privacy === "private" ? "Private" : "Shared";
    $("qr-orb").classList.toggle("on", Boolean(st.ov && st.ov.orbRunning));
    $("qr-orb-lbl").textContent = (st.ov && st.ov.orbRunning) ? "On" : "Bubble";
    $("qr-hud").classList.toggle("on", Boolean(st.hudWakeLock));
    if (isIos || isPwa) { $("qr-orb").classList.add("hidden"); $("qr-screen").classList.add("hidden"); if (isPwa && !navigator.wakeLock) { $("qr-hud").classList.add("hidden"); $("quick-rail").style.gridTemplateColumns = "1fr"; } else { $("quick-rail").style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))"; } } if (isPwa && isIos && $("btn-sight-torch")) $("btn-sight-torch").classList.add("hidden");
    document.querySelectorAll(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.getAttribute("data-pillar") === st.pillar));

    const vp = $("main-viewport");
    if (st.pillar === "home") vp.innerHTML = renderHome(b);
    else if (st.pillar === "memory") vp.innerHTML = renderMemory(b);
    else if (st.pillar === "create") vp.innerHTML = renderCreate(b);
    else vp.innerHTML = renderSettings(b);

    bindViewportEvents(b);
    syncScreenSecurity();
    if (st.pillar === "memory" && st.memTab === "core") startCoreCanvas(b);
    if (st.chatOpen) renderChatFeed();
    if (st.historyOpen) renderHistory();
    if (st.cvOpen) renderCanvasStage();
  }

  let coreRafId = null;
  const coreCam = { zoom: 1.0, targetZoom: 1.0, rotX: 0.28, rotY: 0.4, velX: 0, velY: 0.0025 };

  function shadeHex(hex, factor) {
    const c = hexRgb(hex);
    return "rgb(" + Math.min(255, Math.round(c[0] * factor)) + "," + Math.min(255, Math.round(c[1] * factor)) + "," + Math.min(255, Math.round(c[2] * factor)) + ")";
  }

  function startCoreCanvas(b) {
    if (coreRafId) { cancelAnimationFrame(coreRafId); coreRafId = null; }
    const cvs = $("jarvis-core-canvas"); if (!cvs) return;
    const bindCoreCategoryChips = () => {
      const bar = document.querySelector(".core-cat-bar");
      if (!bar) return;
      bar.onpointerdown = (e) => e.stopPropagation();
      bar.ontouchstart = (e) => e.stopPropagation();
      bar.querySelectorAll("[data-core-cat]").forEach((btn) => {
        btn.onpointerdown = (e) => e.stopPropagation();
        btn.onclick = (e) => {
          e.stopPropagation();
          bar.querySelectorAll("[data-core-cat]").forEach((x) => x.classList.remove("active"));
          btn.classList.add("active");
          const cat = btn.getAttribute("data-core-cat") || "all";
          closeCoreNodeBottomSheet();
          if (window.CaliHarmonicCore && window.CaliHarmonicCore.setCategoryFilter) {
            window.CaliHarmonicCore.setCategoryFilter(cat);
          }
        };
      });
    };
    bindCoreCategoryChips();
    if (window.CaliHarmonicCore && window.CaliHarmonicCore.mount) {
      const mounted = window.CaliHarmonicCore.mount({
        container: cvs.parentElement,
        hudCanvas: cvs,
        nodes: (b && b.memory_core && b.memory_core.nodes) || [],
        edges: (b && b.memory_core && b.memory_core.edges) || [],
        getPalette,
        getNodes: () => { const cur = window.CaliVault.getBrain(); return (cur && cur.memory_core && cur.memory_core.nodes) || []; },
        getEdges: () => { const cur = window.CaliVault.getBrain(); return (cur && cur.memory_core && cur.memory_core.edges) || []; },
        onSelectNode: (id) => { if (id) openCoreNodeBottomSheet(id); else closeCoreNodeBottomSheet(); },
        zoomInBtn: $("btn-core-zin"),
        zoomOutBtn: $("btn-core-zout"),
        resetBtn: $("btn-core-reset"),
        isActive: () => st.pillar === "memory" && st.memTab === "core"
      });
      if (mounted) return;
    }
    const ctx = cvs.getContext("2d"), dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = Math.max(10, cvs.clientWidth), H = Math.max(10, cvs.clientHeight);
    const syncCoreSize = () => {
      const cw = Math.max(10, cvs.clientWidth), ch = Math.max(10, cvs.clientHeight);
      if (cw !== W || ch !== H || cvs.width !== Math.round(cw * dpr)) {
        W = cw; H = ch;
        cvs.width = Math.round(W * dpr); cvs.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    syncCoreSize();

    const p = getPalette();
    const midHex = p.pri, hiHex = p.hi, hotHex = "#FFFFFF";
    const mems = (b.memory_core && b.memory_core.nodes) || [];

    let sd = 421337;
    const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };

    const anchors = mems.slice(0, 28).map((mem, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, Math.min(28, mems.length)));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 0.54 + (i % 3) * 0.20;
      return { mem, x: Math.sin(phi) * Math.cos(theta) * r, y: Math.cos(phi) * r, z: Math.sin(phi) * Math.sin(theta) * r, seed: rnd() * 6.28 };
    });
    const dust = Array.from({ length: 180 }, () => {
      const u = rnd() * 2 - 1, a = rnd() * 6.28, s = Math.sqrt(1 - u * u);
      const r = rnd() < 0.72 ? (0.84 + rnd() * 0.22) : (0.18 + rnd() * 0.34);
      return { x: s * Math.cos(a) * r, y: u * r, z: s * Math.sin(a) * r, sz: 0.7 + rnd() * 1.6, tw: rnd() * 6.28, bright: rnd() > 0.78 };
    });
    const ticks = Array.from({ length: 96 }, (_, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 96), th = Math.PI * (1 + Math.sqrt(5)) * i;
      const r1 = 0.87 + rnd() * 0.08, r2 = r1 + 0.06 + rnd() * 0.13;
      return { dx: Math.sin(phi) * Math.cos(th), dy: Math.cos(phi), dz: Math.sin(phi) * Math.sin(th), r1, r2, a: 0.2 + rnd() * 0.5 };
    });
    const spokes = Array.from({ length: 14 }, (_, i) => {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 14), th = Math.PI * (1 + Math.sqrt(5)) * i + 0.4;
      return { dx: Math.sin(phi) * Math.cos(th), dy: Math.cos(phi), dz: Math.sin(phi) * Math.sin(th), ph: rnd() * 6.28 };
    });
    const rings = [
      { r: 0.24, tx: 0.25, ty: 0.1, tz: 0.2, sp: 0.45, seg: 5, w: 2.0, br: 0.95 },
      { r: 0.42, tx: 1.05, ty: -0.35, tz: 0.5, sp: -0.30, seg: 7, w: 1.5, br: 0.75 },
      { r: 0.64, tx: -0.78, ty: 0.65, tz: -0.25, sp: 0.22, seg: 9, w: 1.3, br: 0.62 },
      { r: 0.88, tx: 0.52, ty: 1.12, tz: 0.68, sp: -0.16, seg: 12, w: 1.1, br: 0.50 }
    ];

    const ringPt = (r, a, rx, ry, rz) => {
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      const y1 = y * Math.cos(rx), z1 = y * Math.sin(rx);
      const x2 = x * Math.cos(ry) + z1 * Math.sin(ry), z2 = -x * Math.sin(ry) + z1 * Math.cos(ry);
      return [x2 * Math.cos(rz) - y1 * Math.sin(rz), x2 * Math.sin(rz) + y1 * Math.cos(rz), z2];
    };
    const proj = (x, y, z, cx, cy, sc) => {
      const cY = Math.cos(coreCam.rotY), sY = Math.sin(coreCam.rotY), cX = Math.cos(coreCam.rotX), sX = Math.sin(coreCam.rotX);
      const x1 = x * cY - z * sY, z1 = x * sY + z * cY;
      const y2 = y * cX - z1 * sX, z2 = y * sX + z1 * cX;
      const persp = 3.1 / Math.max(0.4, 3.1 - z2 * 0.95);
      return { x: cx + x1 * sc * coreCam.zoom * persp, y: cy + y2 * sc * coreCam.zoom * persp, z: z2, p: persp };
    };

    let hitNodes = [], ct = 0;
    const ptrs = new Map();
    let lastPinch = null, moved = false, downPt = null, prevPt = null;

    cvs.onpointerdown = (e) => { cvs.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; downPt = { x: e.clientX, y: e.clientY }; prevPt = { x: e.clientX, y: e.clientY }; lastPinch = null; };
    cvs.onpointermove = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) {
        const arr = Array.from(ptrs.values()), d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
        if (lastPinch !== null) coreCam.targetZoom = Math.max(0.6, Math.min(2.8, coreCam.targetZoom * (d / lastPinch)));
        lastPinch = d; moved = true; return;
      }
      if (prevPt) {
        const dx = e.clientX - prevPt.x, dy = e.clientY - prevPt.y;
        if (Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 7) moved = true;
        coreCam.velY = dx * 0.0085; coreCam.velX = dy * 0.0085;
        coreCam.rotY += coreCam.velY; coreCam.rotX = Math.max(-1.25, Math.min(1.25, coreCam.rotX + coreCam.velX));
        prevPt = { x: e.clientX, y: e.clientY };
      }
    };
    cvs.onpointerup = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) lastPinch = null;
      if (!moved && downPt) {
        const rect = cvs.getBoundingClientRect(), tx = e.clientX - rect.left, ty = e.clientY - rect.top;
        let best = null, bestD = 30;
        for (let i = hitNodes.length - 1; i >= 0; i--) {
          const d = Math.hypot(hitNodes[i].x - tx, hitNodes[i].y - ty);
          if (d < bestD) { bestD = d; best = hitNodes[i]; }
        }
        if (best && best.mem) openNodeDetail(best.mem.id);
      }
      if (ptrs.size === 0) { prevPt = null; downPt = null; }
    };
    if ($("btn-core-zin")) $("btn-core-zin").onclick = () => { coreCam.targetZoom = Math.min(2.8, coreCam.targetZoom * 1.28); };
    if ($("btn-core-zout")) $("btn-core-zout").onclick = () => { coreCam.targetZoom = Math.max(0.6, coreCam.targetZoom * 0.78); };
    if ($("btn-core-reset")) $("btn-core-reset").onclick = () => { coreCam.targetZoom = 1.0; coreCam.rotX = 0.28; coreCam.rotY = 0.4; coreCam.velX = 0; coreCam.velY = 0.0025; };

    const draw = () => {
      if (document.hidden || st.pillar !== "memory" || st.memTab !== "core" || !$("jarvis-core-canvas")) { coreRafId = null; return; }
      ct += 0.014;
      coreCam.zoom += (coreCam.targetZoom - coreCam.zoom) * 0.12;
      coreCam.rotY += coreCam.velY;
      coreCam.rotX = Math.max(-1.25, Math.min(1.25, coreCam.rotX + coreCam.velX));
      coreCam.velX *= 0.92;
      coreCam.velY = coreCam.velY * 0.96 + 0.0022 * 0.04;

      syncCoreSize();
      const cx = W * 0.5, cy = H * 0.5, sc = Math.min(W, H) * 0.38;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#040308";
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";

      const bloom = ctx.createRadialGradient(cx, cy, 4, cx, cy, sc * 1.45 * coreCam.zoom);
      bloom.addColorStop(0, rgba(midHex, 0.38));
      bloom.addColorStop(0.45, rgba(midHex, 0.14));
      bloom.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = bloom; ctx.fillRect(0, 0, W, H);

      ticks.forEach((tk, idx) => {
        const p1 = proj(tk.dx * tk.r1, tk.dy * tk.r1, tk.dz * tk.r1, cx, cy, sc);
        const p2 = proj(tk.dx * tk.r2, tk.dy * tk.r2, tk.dz * tk.r2, cx, cy, sc);
        ctx.strokeStyle = rgba(idx % 5 === 0 ? hiHex : midHex, Math.max(0.04, (p1.z + 1.1) * 0.28) * tk.a);
        ctx.lineWidth = idx % 7 === 0 ? 1.4 : 0.8;
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      });

      rings.forEach((rg, rIdx) => {
        const rot = ct * rg.sp, segArc = (Math.PI * 2) / rg.seg;
        for (let s = 0; s < rg.seg; s++) {
          const a0 = s * segArc + rot, a1 = a0 + segArc * 0.62;
          ctx.beginPath(); let avgZ = 0;
          for (let k = 0; k <= 8; k++) {
            const pt = ringPt(rg.r, a0 + ((a1 - a0) * k) / 8, rg.tx, rg.ty, rg.tz);
            const pr = proj(pt[0], pt[1], pt[2], cx, cy, sc);
            avgZ += pr.z; if (k === 0) ctx.moveTo(pr.x, pr.y); else ctx.lineTo(pr.x, pr.y);
          }
          const a = Math.max(0.06, (avgZ / 9 + 1.15) * 0.34) * rg.br;
          ctx.strokeStyle = rgba(midHex, a * 0.55); ctx.lineWidth = rg.w + 2; ctx.stroke();
          ctx.strokeStyle = rgba(rIdx === 0 ? hotHex : hiHex, a * 0.9); ctx.lineWidth = rg.w * 0.65; ctx.stroke();
        }
      });

      spokes.forEach((sp, i) => {
        const p0 = proj(sp.dx * 0.16, sp.dy * 0.16, sp.dz * 0.16, cx, cy, sc);
        const p1 = proj(sp.dx * 0.98, sp.dy * 0.98, sp.dz * 0.98, cx, cy, sc);
        const a = Math.max(0.04, ((p0.z + p1.z) * 0.5 + 1.1) * 0.22) * (0.55 + 0.45 * Math.sin(ct * 2.1 + sp.ph));
        drawElectricArc(ctx, p0.x, p0.y, p1.x, p1.y, i % 3 === 0 ? hotHex : hiHex, a * 1.15, sp.ph + i);
      });

      dust.forEach((d) => {
        const pr = proj(d.x, d.y, d.z, cx, cy, sc);
        const a = Math.max(0.03, (pr.z + 1.1) * 0.32) * (0.45 + 0.55 * Math.sin(ct * 2.4 + d.tw));
        ctx.fillStyle = rgba(d.bright ? hotHex : hiHex, a);
        ctx.beginPath(); ctx.arc(pr.x, pr.y, d.sz * Math.min(1.4, pr.p * 0.85), 0, Math.PI * 2); ctx.fill();
      });

      const cP = (14 + Math.sin(ct * 2.8) * 2.2) * Math.min(1.45, coreCam.zoom);
      const ng = ctx.createRadialGradient(cx, cy, 1, cx, cy, cP * 3.0);
      ng.addColorStop(0, hotHex); ng.addColorStop(0.26, rgba(hiHex, 0.85)); ng.addColorStop(0.58, rgba(midHex, 0.35)); ng.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = ng; ctx.beginPath(); ctx.arc(cx, cy, cP * 3.0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba(hotHex, 0.88); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(cx, cy, cP * 0.72, 0, Math.PI * 2); ctx.stroke();

      const projected = anchors.map((a) => { const pr = proj(a.x, a.y, a.z, cx, cy, sc); return { mem: a.mem, x: pr.x, y: pr.y, z: pr.z, p: pr.p, seed: a.seed }; });
      const sorted = projected.sort((a, b) => a.z - b.z);
      hitNodes = sorted;
      sorted.forEach((n) => {
        const alpha = Math.min(1, 0.42 + (n.z + 1) * 0.34);
        const sz = 7.5 * Math.min(1.5, n.p * 0.88) * Math.min(1.3, Math.sqrt(coreCam.zoom));
        const fg = ctx.createRadialGradient(n.x, n.y, 0.5, n.x, n.y, sz * 2.6);
        fg.addColorStop(0, rgba(hiHex, 0.65 * alpha)); fg.addColorStop(0.4, rgba(midHex, 0.3 * alpha)); fg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(n.x, n.y, sz * 2.6, 0, Math.PI * 2); ctx.fill();
        const bw = Math.max(2.6, sz * 0.36), bh = sz * 1.85;
        ctx.fillStyle = rgba(hotHex, alpha);
        ctx.beginPath(); ctx.roundRect(n.x - bw / 2, n.y - bh / 2, bw, bh, bw / 2); ctx.fill();
      });

      ctx.globalCompositeOperation = "source-over";
      coreRafId = requestAnimationFrame(draw);
    };
    coreRafId = requestAnimationFrame(draw);
  }

  function openCodedPicker(title, options, currentVal, onSelect) {
    const root = $("overlay-picker"); if (!root) return;
    root.classList.remove("hidden");
    root.innerHTML = '<div class="picker-sheet"><div class="grab-handle"></div><div class="flex justify-between items-center" style="margin-bottom:4px;"><span class="s-title">' + esc(title) + '</span><button id="pk-close" type="button" class="btn btn-sm">Close</button></div><div class="stack no-scroll" style="overflow-y:auto;">' +
      options.map((o) => '<button type="button" class="picker-opt ' + (o.value === currentVal ? "selected" : "") + '" data-pk-val="' + esc(o.value) + '"><span>' + esc(o.label) + '</span>' + (o.value === currentVal ? '<span>✓</span>' : '') + '</button>').join("") +
      '</div></div>';
    const closePk = () => { root.classList.add("hidden"); root.innerHTML = ""; };
    root.onclick = (e) => { if (e.target === root) closePk(); };
    $("pk-close").onclick = closePk;
    root.querySelectorAll("[data-pk-val]").forEach((btn) => {
      btn.onclick = () => { const v = btn.getAttribute("data-pk-val"); closePk(); onSelect(v); };
    });
  }

  function bindViewportEvents(b) {
    const vp = $("main-viewport");
    function bindHomeLinkHeroOnly(b) {
      const hero = $("home-link-hero");
      if (!hero) return;
      const q = (id) => hero.querySelector("#" + id);
      if (q("btn-home-map-tog")) q("btn-home-map-tog").onclick = () => { st.homeMapExpanded = !st.homeMapExpanded; updateHomeLinkCardPartial(); };
      if (q("btn-home-map-fs")) q("btn-home-map-fs").onclick = openFullScreenMap;
      if (q("btn-home-nav")) q("btn-home-nav").onclick = () => openCaliLinkSheet("map");
      if (q("home-link-msg-form")) q("home-link-msg-form").onsubmit = async (e) => { e.preventDefault(); const inp = q("home-link-msg-inp"); const v = (inp && inp.value || "").trim(); if (!v) return; inp.value = ""; try { await window.CaliLink.sendMessage(v); toast("Encrypted note sent"); } catch (err) { toast(err.message); } };
      if (q("btn-link-open")) q("btn-link-open").onclick = () => openCaliLinkSheet("overview");
      if (q("btn-link-sh")) q("btn-link-sh").onclick = () => openCaliLinkSheet("shared");
      if (q("btn-link-ping")) q("btn-link-ping").onclick = async () => { toast("Syncing Cali Link..."); await window.CaliLink.publishPresence().catch(() => {}); await window.CaliLink.pullUpdates().catch(() => {}); updateHomeLinkCardPartial(); };
      if (q("btn-link-stop-sos")) q("btn-link-stop-sos").onclick = async () => { await window.CaliLink.stopEmergencySos(); updateHomeLinkCardPartial(); toast("Emergency SOS ended — partner notified"); };
      if (q("btn-link-sos")) q("btn-link-sos").onclick = async () => { if (b.workspace.cali_link && b.workspace.cali_link.sosActive) { await window.CaliLink.stopEmergencySos(); updateHomeLinkCardPartial(); toast("Emergency SOS ended — partner notified"); return; } openConfirmSheet("Send Emergency SOS?", "Immediately send your exact street address, closest landmarks, motion state & battery to " + ((b.workspace.cali_link && b.workspace.cali_link.partnerName) || "your partner") + "?", "Send SOS", async () => { try { await window.CaliLink.sendEmergencySos(""); updateHomeLinkCardPartial(); toast("Emergency SOS sent!"); } catch (e) { toast(e.message); } }); };
      if (q("btn-lmsg-map")) q("btn-lmsg-map").onclick = () => openCaliLinkSheet("map");
      if (q("btn-lmsg-reply")) q("btn-lmsg-reply").onclick = async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliVault.seal({ skipDiskSync: true }); } openCaliLinkSheet("overview"); setTimeout(() => { if ($("cl-msg-inp")) $("cl-msg-inp").focus(); }, 120); };
      if (q("btn-lmsg-task")) q("btn-lmsg-task").onclick = async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; m.approved = true; b.workspace.tasks.unshift({ id: "tsk_" + Date.now(), kind: "reminder", text: m.from + ": " + m.text, due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); updateHomeLinkCardPartial(); toast("Added to Tasks"); } };
      if (q("btn-lmsg-sh")) q("btn-lmsg-sh").onclick = async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliLink.updateSharedItem("add", m.text); updateHomeLinkCardPartial(); toast("Added to Shared List"); } };
      if (q("btn-lmsg-note")) q("btn-lmsg-note").onclick = async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; b.workspace.tasks.unshift({ id: "nt_" + Date.now(), kind: "note", text: m.from + ": " + m.text, due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); updateHomeLinkCardPartial(); toast("Saved to Notes"); } };
      if (q("btn-lmsg-ok")) q("btn-lmsg-ok").onclick = async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliVault.seal({ skipDiskSync: true }); updateHomeLinkCardPartial(); } };
      const mc = q("home-mini-map");
      if (mc && window.CaliLiveMap && window.CaliLink && window.CaliLink.isPaired()) {
        const _ls = window.CaliLink.getPartnerStatusSummary();
        const _loc = b.profile && b.profile.location;
        const _pal = getPalette();
        window.CaliLiveMap.renderMiniMap(mc, {
          isLight: Boolean(_pal.light), pri: _pal.pri,
          myPos: (_loc && Number.isFinite(Number(_loc.lat))) ? { lat: Number(_loc.lat), lon: Number(_loc.lon), label: "Me" } : null,
          partnerPos: (_ls && Number.isFinite(_ls.lat)) ? { lat: _ls.lat, lon: _ls.lon, label: _ls.partnerName } : null,
          partnerSos: Boolean(_ls && _ls.state === "sos"),
          myTrip: b.workspace.cali_link && b.workspace.cali_link.activeTrip,
          partnerTrip: _ls && _ls.trip,
        homeGeofence: b.workspace.cali_link && b.workspace.cali_link.homeGeofence,
        workGeofence: b.workspace.cali_link && b.workspace.cali_link.workGeofence
        });
      }
    }
    function updateHomeLinkCardPartial() {
      const hero = $("home-link-hero");
      if (!hero) { if (st.pillar === "home") render(); return; }
      const tmp = document.createElement("div");
      tmp.innerHTML = renderHome(b);
      const fresh = tmp.querySelector("#home-link-hero");
      if (fresh) { hero.outerHTML = fresh.outerHTML; bindHomeLinkHeroOnly(b); }
    }
    window.__caliUpdateHomeLinkPartial = updateHomeLinkCardPartial;
    function updateHomeOrganizerPartial() {
      const card = $("home-organizer-card");
      if (!card) { render(); return; }
      const tmp = document.createElement("div");
      tmp.innerHTML = renderHome(b);
      const fresh = tmp.querySelector("#home-organizer-card");
      if (fresh) { card.innerHTML = fresh.innerHTML; bindViewportEvents(b); syncScreenSecurity(); }
      else render();
    }
    vp.querySelectorAll("[data-htab]").forEach((x) => x.addEventListener("click", () => { st.homeTab = x.getAttribute("data-htab"); updateHomeOrganizerPartial(); }));
    vp.querySelectorAll("[data-mtab]").forEach((x) => x.addEventListener("click", () => { st.memTab = x.getAttribute("data-mtab"); render(); }));
    vp.querySelectorAll("[data-ctab]").forEach((x) => x.addEventListener("click", () => { st.createTab = x.getAttribute("data-ctab"); render(); }));
    vp.querySelectorAll("[data-stab]").forEach((x) => x.addEventListener("click", () => { st.setTab = x.getAttribute("data-stab"); render(); }));

    const stageEl = $("stage-wrap");
    if (stageEl) {
      const setPtr = (e) => {
        const r = stageEl.getBoundingClientRect();
        const cx = e.touches ? e.touches[0].clientX : e.clientX, cy = e.touches ? e.touches[0].clientY : e.clientY;
        st.ptr.x = Math.max(0, Math.min(1, (cx - r.left) / r.width));
        st.ptr.y = Math.max(0, Math.min(1, (cy - r.top) / r.height));
      };
      stageEl.addEventListener("pointerdown", (e) => { st.ptr.active = true; setPtr(e); st.targetEnergy = 0.65; });
      stageEl.addEventListener("pointermove", (e) => { if (st.ptr.active || e.pointerType === "mouse") setPtr(e); });
      stageEl.addEventListener("click", () => openVoiceHud());
    }
    if ($("horizon-tap")) $("horizon-tap").addEventListener("click", () => openVoiceHud());
    if ($("btn-home-speak")) $("btn-home-speak").addEventListener("click", () => openVoiceHud());
    if ($("btn-home-chat")) $("btn-home-chat").addEventListener("click", () => openChat());
    if ($("btn-wx-refresh")) $("btn-wx-refresh").addEventListener("click", async () => {
      toast("Updating location & weather...");
      const locRes = await window.CaliBrain.getNativeLocation(b, true).catch((e) => ({ ok: false, error: e.message }));
      if (!locRes || !locRes.ok) {
        toast((locRes && locRes.error) || "Could not update location");
      } else if (locRes.location && locRes.location.label) {
        toast("Location updated: " + locRes.location.label);
      }
      const wx = await window.CaliBrain.fetchWeatherAndCalamity(b.profile.location || {}).catch(() => null);
      if (wx) { st.weather = wx.weather; st.calamity = wx.calamity; render(); }
    });
    vp.querySelectorAll("[data-med]").forEach((x) => x.addEventListener("click", async () => {
      const act = x.getAttribute("data-med");
      const r = await window.CaliBrain.controlMediaNative(act);
      if (r && r.ok) {
        if (act === "play_pause") { st.musicPlaying = !st.musicPlaying; st.musicEverActive = true; render(); }
        setTimeout(async () => {
          if (window.CaliBrain.getMediaStatusNative) {
            const ms = await window.CaliBrain.getMediaStatusNative().catch(() => null);
            if (ms && ms.ok) {
              st.musicPlaying = Boolean(ms.musicActive);
              if (st.musicPlaying) st.musicEverActive = true;
              if (ms.maxVolume > 0) st.musicVolPct = Math.round((ms.volume / ms.maxVolume) * 100); if (ms.track) { st.musicTrack = String(ms.track); st.musicArtist = String(ms.artist || ""); }
              if (st.pillar === "home") render();
            }
          }
        }, 380);
      }
      else toast("Start a music app first");
    }));
    if ($("helper-search-inp")) $("helper-search-inp").addEventListener("input", (e) => {
      const pos = e.target.selectionStart;
      st.helperQuery = e.target.value;
      render();
      const ni = $("helper-search-inp"); if (ni) { ni.focus(); try { ni.setSelectionRange(pos, pos); } catch {} }
    });
    vp.querySelectorAll("[data-rt-preset]").forEach((x) => x.addEventListener("click", async () => {
      const k = x.getAttribute("data-rt-preset");
      const presets = {
        bedtime: { name: "Bedtime Wind-Down", triggerType: "manual", triggerValue: "", actionType: "stealth_quiet", actionValue: "" },
        lowbatt: { name: "Low Battery Saver (<20%)", triggerType: "battery_below", triggerValue: "20", actionType: "stealth_quiet", actionValue: "" },
        morning: { name: "Morning Voice Check-In", triggerType: "manual", triggerValue: "", actionType: "open_voice", actionValue: "" }
      };
      const pr = presets[k]; if (!pr) return;
      b.workspace.flows.unshift(Object.assign({ id: "fl_" + Date.now(), enabled: true, lastRunAt: null }, pr));
      await window.CaliVault.seal(); if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground();
    if (capPlugins.CaliNative && capPlugins.CaliNative.getAppBuildInfo) { capPlugins.CaliNative.getAppBuildInfo().then((bi) => { if (bi && bi.nativeVersion) { window.CALI_NATIVE_VERSION = String(bi.nativeVersion); } }).catch(() => {}); }
    if (window.__caliPendingHealth && window.CaliBrain.ingestHealthTelemetry) { const ph = window.__caliPendingHealth; window.__caliPendingHealth = null; window.CaliBrain.ingestHealthTelemetry(ph).then(() => render()).catch(() => {}); }
    syncWakeWordListener(b);
    if (window.CaliBrain.syncAutomationsToNative) window.CaliBrain.syncAutomationsToNative().catch(() => {});
    if (window.CaliBrain.pullBackgroundAutomationReports) window.CaliBrain.pullBackgroundAutomationReports().then((n) => { if (n > 0) { render(); toast(n + " automation report(s) received"); } }).catch(() => {});
    setTimeout(() => { if (window.CaliVault && window.CaliVault.isUnlocked() && window.CaliBrain.evaluateDueAutomations) window.CaliBrain.evaluateDueAutomations().then((r) => { if (r && r.length) render(); }).catch(() => {}); }, 8000);
    if (window.CaliLink && window.CaliLink.isPaired()) { window.CaliLink.connectRealtime(); window.CaliLink.pullUpdates().catch(() => {}); window.CaliLink.publishPresence().catch(() => {}); window.CaliLink.syncNativeBackgroundWorker().catch(() => {}); } render(); toast("Added routine: " + pr.name);
    }));

    if ($("ws-add-form")) $("ws-add-form").addEventListener("submit", async (e) => { e.preventDefault(); const txt = ($("ws-add-inp").value || "").trim(); if (!txt) return; b.workspace.tasks.unshift({ id: "tsk_" + Date.now(), kind: st.homeTab === "notes" ? "note" : "reminder", text: txt, due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); render(); });
    if ($("btn-clear-done")) $("btn-clear-done").addEventListener("click", () => openConfirmSheet("Clear completed items?", "Remove all checked items in this tab?", "Clear Done", async () => { b.workspace.tasks = b.workspace.tasks.filter((t) => !t.done || (st.homeTab === "notes" ? t.kind !== "note" : t.kind === "note")); await window.CaliVault.seal(); render(); }));
    vp.querySelectorAll("[data-tog-t]").forEach((x) => x.addEventListener("click", async () => { const t = b.workspace.tasks.find((i) => i.id === x.getAttribute("data-tog-t")); if (t) { t.done = !t.done; await window.CaliVault.seal(); render(); } }));
    vp.querySelectorAll("[data-del-t]").forEach((x) => x.addEventListener("click", () => { const id = x.getAttribute("data-del-t"); const idx = b.workspace.tasks.findIndex((i) => i.id === id); if (idx < 0) return; const item = b.workspace.tasks[idx]; openConfirmSheet("Delete item?", "Remove \"" + String(item.text || "").slice(0, 60) + "\"?", "Delete", async () => { const removed = b.workspace.tasks.splice(idx, 1)[0]; await window.CaliVault.seal(); render(); toast("Item deleted", { onUndo: async () => { b.workspace.tasks.splice(idx, 0, removed); await window.CaliVault.seal(); render(); } }); }); }));
    if ($("btn-cal-sync")) $("btn-cal-sync").addEventListener("click", async () => { const r = await window.CaliBrain.getCalendarEvents(7, true); if (r && r.ok) { st.calEvents = r.events || []; toast("Synced " + st.calEvents.length + " events"); render(); } else toast("Allow Calendar access to sync"); });
    if ($("btn-cal-add")) $("btn-cal-add").addEventListener("click", () => window.CaliBrain.addCalendarEvent({ title: "Cali Event" }));
    if ($("jrn-add-form")) $("jrn-add-form").addEventListener("submit", async (e) => { e.preventDefault(); const txt = ($("jrn-add-inp").value || "").trim(); if (!txt) return; b.workspace.journal_entries.unshift({ id: "jrn_" + Date.now(), timestamp: new Date().toISOString(), title: txt.slice(0, 32), raw_text: txt, mood: "Private" }); await window.CaliVault.seal(); render(); toast("Reflection saved"); });
    if ($("btn-calam-tog")) $("btn-calam-tog").addEventListener("click", () => { st.calamityOpen = !st.calamityOpen; render(); });
    if ($("btn-hb-act")) $("btn-hb-act").addEventListener("click", async () => { const c = b.workspace.proactive_card; b.workspace.proactive_card = null; await window.CaliVault.seal({ skipDiskSync: true }); openChat(); if (c && c.action_prompt) sendChat(c.action_prompt); });
    if ($("btn-hb-dismiss")) $("btn-hb-dismiss").addEventListener("click", async () => { const c = b.workspace.proactive_card; if (window.CaliBrain.recordDeclinedSuggestion) await window.CaliBrain.recordDeclinedSuggestion(c, "not_now"); render(); toast("Got it — Cali learned to hold off on similar nudges"); });
    if ($("btn-exit-guest")) $("btn-exit-guest").addEventListener("click", toggleGuestMode);
    if ($("btn-guest-chat")) $("btn-guest-chat").addEventListener("click", openChat);
    if ($("btn-guest-voice")) $("btn-guest-voice").addEventListener("click", openVoiceHud);
    if ($("btn-home-health")) $("btn-home-health").addEventListener("click", openHealthSheet);
    if ($("btn-hl-alert-open")) $("btn-hl-alert-open").addEventListener("click", openHealthSheet);
    if ($("btn-home-map-tog")) $("btn-home-map-tog").addEventListener("click", () => { st.homeMapExpanded = !st.homeMapExpanded; updateHomeLinkCardPartial(); });
    if ($("btn-home-map-fs")) $("btn-home-map-fs").addEventListener("click", openFullScreenMap);
    if ($("btn-home-nav")) $("btn-home-nav").addEventListener("click", () => openCaliLinkSheet("map"));
    if ($("home-mini-map") && window.CaliLiveMap && window.CaliLink && window.CaliLink.isPaired()) {
      const _ls = window.CaliLink.getPartnerStatusSummary();
      const _loc = b.profile && b.profile.location;
      const _pal = getPalette();
      window.CaliLiveMap.renderMiniMap($("home-mini-map"), {
        isLight: Boolean(_pal.light), pri: _pal.pri,
        myPos: (_loc && Number.isFinite(Number(_loc.lat))) ? { lat: Number(_loc.lat), lon: Number(_loc.lon), label: "Me" } : null,
        partnerPos: (_ls && Number.isFinite(_ls.lat)) ? { lat: _ls.lat, lon: _ls.lon, label: _ls.partnerName } : null,
        partnerSos: Boolean(_ls && _ls.state === "sos"),
        myTrip: b.workspace.cali_link && b.workspace.cali_link.activeTrip,
        partnerTrip: _ls && _ls.trip,
        homeGeofence: b.workspace.cali_link && b.workspace.cali_link.homeGeofence,
        workGeofence: b.workspace.cali_link && b.workspace.cali_link.workGeofence
      });
    }
    if ($("btn-lmsg-map")) $("btn-lmsg-map").addEventListener("click", () => openCaliLinkSheet("map"));
    if ($("btn-lmsg-reply")) $("btn-lmsg-reply").addEventListener("click", async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliVault.seal({ skipDiskSync: true }); } openCaliLinkSheet("overview"); setTimeout(() => { if ($("cl-msg-inp")) $("cl-msg-inp").focus(); }, 120); });
    if ($("btn-lmsg-sh")) $("btn-lmsg-sh").addEventListener("click", async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliLink.updateSharedItem("add", m.text); updateHomeLinkCardPartial(); toast("Added to Shared List"); } });
    if ($("btn-lmsg-note")) $("btn-lmsg-note").addEventListener("click", async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; b.workspace.tasks.unshift({ id: "nt_" + Date.now(), kind: "note", text: m.from + ": " + m.text, due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); updateHomeLinkCardPartial(); toast("Saved to Notes"); } });
    if ($("btn-hm-prev")) $("btn-hm-prev").addEventListener("click", () => window.CaliBrain.controlMediaNative && window.CaliBrain.controlMediaNative("previous").catch(() => {}));
    if ($("btn-hm-play")) $("btn-hm-play").addEventListener("click", () => window.CaliBrain.controlMediaNative && window.CaliBrain.controlMediaNative("play_pause").catch(() => {}));
    if ($("btn-hm-next")) $("btn-hm-next").addEventListener("click", () => window.CaliBrain.controlMediaNative && window.CaliBrain.controlMediaNative("next").catch(() => {}));
    if ($("btn-bento-vitals")) $("btn-bento-vitals").addEventListener("click", openHealthSheet);
    if ($("btn-bento-auto")) $("btn-bento-auto").addEventListener("click", openAutomationsSheet);
    if ($("btn-bento-brief")) $("btn-bento-brief").addEventListener("click", () => { st.homeTab = "calendar"; updateHomeOrganizerPartial(); });
    if ($("btn-bento-resume")) $("btn-bento-resume").addEventListener("click", openChat);
    if ($("btn-qd-cam")) $("btn-qd-cam").addEventListener("click", () => openSightHud("guide"));
    if ($("btn-qd-ppg")) $("btn-qd-ppg").addEventListener("click", openPulseScannerSheet);
    if ($("btn-qd-map")) $("btn-qd-map").addEventListener("click", openFullScreenMap);
    if ($("btn-qd-lan")) $("btn-qd-lan").addEventListener("click", () => { const cams = (b.workspace && b.workspace.cameras) || []; if (cams.length) openCameraViewerSheet(cams[0].id); else openTapoSetupSheet(); });
    if ($("home-link-msg-form")) $("home-link-msg-form").addEventListener("submit", async (e) => { e.preventDefault(); const inp = $("home-link-msg-inp"); const v = (inp && inp.value || "").trim(); if (!v) return; inp.value = ""; try { await window.CaliLink.sendMessage(v); toast("Encrypted note sent"); } catch (err) { toast(err.message); } });
    if ($("btn-link-open")) $("btn-link-open").addEventListener("click", () => openCaliLinkSheet("overview"));
    if ($("btn-link-ping")) $("btn-link-ping").addEventListener("click", async () => { toast("Syncing Cali Link..."); await window.CaliLink.publishPresence().catch(() => {}); await window.CaliLink.pullUpdates().catch(() => {}); render(); });
    if ($("btn-link-sh")) $("btn-link-sh").addEventListener("click", () => openCaliLinkSheet("shared"));
    if ($("btn-link-msg")) $("btn-link-msg").addEventListener("click", () => openCaliLinkSheet("overview"));
    if ($("btn-link-stop-sos")) $("btn-link-stop-sos").addEventListener("click", async () => { await window.CaliLink.stopEmergencySos(); render(); toast("Emergency SOS stopped — partner notified"); });
    if ($("btn-link-sos")) $("btn-link-sos").addEventListener("click", async () => { if (b.workspace.cali_link && b.workspace.cali_link.sosActive) { await window.CaliLink.stopEmergencySos(); render(); toast("Emergency SOS ended — partner notified"); return; } openConfirmSheet("Send Emergency SOS?", "Immediately send your exact street address, closest landmarks, motion state & battery to " + ((b.workspace.cali_link && b.workspace.cali_link.partnerName) || "your partner") + "?", "Send SOS", async () => { try { await window.CaliLink.sendEmergencySos(""); toast("Emergency SOS sent!"); } catch (e) { toast(e.message); } }); });
    if ($("btn-lmsg-task")) $("btn-lmsg-task").addEventListener("click", async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; m.approved = true; b.workspace.tasks.unshift({ id: "tsk_" + Date.now(), kind: "reminder", text: m.from + ": " + m.text, due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); render(); toast("Added to Tasks"); } });
    if ($("btn-lmsg-ok")) $("btn-lmsg-ok").addEventListener("click", async () => { const lc = b.workspace.cali_link; const m = lc && (lc.messages || []).find((x) => !x.read && x.fromId !== lc.myId); if (m) { m.read = true; await window.CaliVault.seal({ skipDiskSync: true }); render(); } });
    if ($("btn-dec-ok")) $("btn-dec-ok").addEventListener("click", async () => { const d = b.workspace.pending_decisions.shift(); if (d && d.capability === "update_memory" && d.params) window.CaliBrain.upsertMemoryInBrain(b, { key: d.params.key, value: d.params.after_value, details: d.params.details, category: d.params.category }); await window.CaliVault.seal(); toast("Approved"); render(); });
    if ($("btn-dec-no")) $("btn-dec-no").addEventListener("click", async () => { b.workspace.pending_decisions.shift(); await window.CaliVault.seal(); render(); });
    if ($("btn-jump-res")) $("btn-jump-res").addEventListener("click", () => { st.pillar = "create"; st.createTab = "research"; render(); });
    vp.querySelectorAll("[data-dial]").forEach((x) => x.addEventListener("click", () => window.CaliBrain.dialContactNative(x.getAttribute("data-dial"))));
    vp.querySelectorAll("[data-sms]").forEach((x) => x.addEventListener("click", () => window.CaliBrain.draftSmsNative(x.getAttribute("data-sms"), "")));

    if ($("btn-tidy-mem")) $("btn-tidy-mem").addEventListener("click", async () => { toast("Tidying up memory..."); try { const r = await window.CaliBrain.runDreamConsolidation(); toast("Organized: " + r.mergedDupes + " merged, " + r.newLinks + " links"); render(); } catch (e) { toast(e.message); } });
    if ($("mem-add-form")) $("mem-add-form").addEventListener("submit", async (e) => { e.preventDefault(); const v = ($("mem-add-inp").value || "").trim(); if (!v) return; window.CaliBrain.upsertMemoryInBrain(b, { value: v, category: "preferences" }); await window.CaliVault.seal(); render(); toast("Remembered"); });
    vp.querySelectorAll("[data-open-node]").forEach((x) => x.addEventListener("click", () => openNodeDetail(x.getAttribute("data-open-node"))));
    if ($("btn-br-sync")) $("btn-br-sync").addEventListener("click", async () => { await window.CaliVault.syncSharedMemoryBridge(); toast("Shared apps synced"); });
    if ($("btn-br-pull")) $("btn-br-pull").addEventListener("click", async () => { const r = await window.CaliBrain.consumeAgencyMemoryUpdates();
    if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground(); toast(r.count > 0 ? ("Merged " + r.count + " updates") : "All up to date"); render(); });
    if ($("btn-br-exp")) $("btn-br-exp").addEventListener("click", async () => { try { const r = await window.CaliVault.exportSharedBrainAndShare($("br-exp-pass").value, $("br-inc-keys").checked); $("br-exp-pass").value = ""; toast("Exported " + r.sharedNodes + " shared memories"); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-tog-scope]").forEach((x) => x.addEventListener("click", async () => { const n = b.memory_core.nodes.find((i) => i.id === x.getAttribute("data-tog-scope")); if (n) { n.scope = n.scope === "shared" ? "personal" : "shared"; await window.CaliVault.seal(); render(); } }));

    if ($("st-build-form")) $("st-build-form").addEventListener("submit", async (e) => { e.preventDefault(); const spec = ($("st-build-inp").value || "").trim(); if (!spec) return; toast("Building your project..."); try { const r = await window.CaliBrain.generateStudioArtifact({ spec, format: "html", skillSlug: st.cvSkill || spec }); openCanvas(r.artifact.id); } catch (err) { toast(err.message); } });
    vp.querySelectorAll("[data-del-art]").forEach((x) => x.addEventListener("click", (e) => {
      e.stopPropagation();
      const aid = x.getAttribute("data-del-art");
      const hit = (b.workspace.artifacts || []).find((i) => i.id === aid);
      openConfirmSheet("Delete project?", "Permanently remove \"" + (hit ? hit.title : "this project") + "\"?", "Delete", async () => {
        b.workspace.artifacts = (b.workspace.artifacts || []).filter((i) => i.id !== aid);
        if (st.cvArtId === aid) closeCanvas();
        await window.CaliVault.seal(); render(); toast("Project deleted");
      });
    }));
    vp.querySelectorAll("[data-open-art]").forEach((x) => x.addEventListener("click", () => openCanvas(x.getAttribute("data-open-art"))));
    if ($("res-start-form")) $("res-start-form").addEventListener("submit", async (e) => { e.preventDefault(); const t = ($("res-topic-inp").value || "").trim(); if (!t) return; try { await window.CaliBrain.startDeepResearch(t); toast("Research started in background"); render(); } catch (err) { toast(err.message); } });
    vp.querySelectorAll("[data-res-resume]").forEach((x) => x.addEventListener("click", () => { window.CaliBrain.runDeepResearchJob(x.getAttribute("data-res-resume")); toast("Continuing research..."); }));
    vp.querySelectorAll("[data-res-cancel]").forEach((x) => x.addEventListener("click", () => { const jid = x.getAttribute("data-res-cancel"); openConfirmSheet("Stop research?", "Cancel this Deep Research job?", "Stop", async () => { const j = (b.workspace.research_jobs || []).find((i) => i.id === jid); if (j) { j.status = "CANCELED"; await window.CaliVault.seal(); render(); } }); }));
    vp.querySelectorAll("[data-sk-tab]").forEach((x) => x.addEventListener("click", () => { st.skillsTab = x.getAttribute("data-sk-tab"); if (st.skillsTab === "github" && !st.ghItems.length) loadGithubCatalog(); else render(); }));
    if ($("btn-sk-starter")) $("btn-sk-starter").addEventListener("click", async () => { toast("Adding starter helpers..."); try { const r = await window.CaliBrain.installAgencyStarterPack(); toast("Added " + r.length + " helpers"); render(); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-sk-pin]").forEach((x) => x.addEventListener("click", async () => { const sk = b.workspace.skills.find((i) => i.slug === x.getAttribute("data-sk-pin")); if (sk) { sk.pinned = !sk.pinned; await window.CaliVault.seal(); render(); toast(sk.pinned ? (sk.name + " pinned Always On") : (sk.name + " unpinned")); } }));
    vp.querySelectorAll("[data-sk-rm]").forEach((x) => x.addEventListener("click", () => { const slug = x.getAttribute("data-sk-rm"); openConfirmSheet("Remove helper?", "Remove this specialist helper from Cali?", "Remove", async () => { b.workspace.skills = b.workspace.skills.filter((i) => i.slug !== slug); await window.CaliVault.seal(); render(); toast("Helper removed"); }); }));
    vp.querySelectorAll("[data-gh-div]").forEach((x) => x.addEventListener("click", () => { st.ghDiv = x.getAttribute("data-gh-div"); loadGithubCatalog(); }));
    vp.querySelectorAll("[data-gh-inst]").forEach((x) => x.addEventListener("click", async () => { x.textContent = "..."; try { const sk = await window.CaliBrain.installSkillFromUrl(x.getAttribute("data-gh-inst"), { name: x.getAttribute("data-gh-name"), division: st.ghDiv }); x.textContent = "Added"; toast("Added " + sk.name); } catch (e) { x.textContent = "Retry"; toast(e.message); } }));
    if ($("btn-sk-url-go")) $("btn-sk-url-go").addEventListener("click", async () => { try { const sk = await window.CaliBrain.installSkillFromUrl($("sk-url-inp").value); toast("Added " + sk.name); st.skillsTab = "installed"; render(); } catch (e) { toast(e.message); } });
    if ($("sk-file-inp")) $("sk-file-inp").addEventListener("change", async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const sk = await window.CaliBrain.installSkillFromText(await f.text(), f.name); toast("Added " + sk.name); st.skillsTab = "installed"; render(); });

    if ($("btn-lan-scan")) $("btn-lan-scan").addEventListener("click", async () => { st.lanScanning = true; render(); const r = await window.CaliBrain.getWifiAndLanInfo(true); st.lanWifi = r.wifi; st.lanDevices = r.devices || []; st.lanScanning = false; toast("Found " + st.lanDevices.length + " device(s)"); render(); });
    vp.querySelectorAll("[data-open-lan]").forEach((x) => x.addEventListener("click", () => openLanDetail(x.getAttribute("data-open-lan"))));
    if ($("btn-pick-trig")) $("btn-pick-trig").addEventListener("click", () => openCodedPicker("When this happens...", [{"value":"wifi_ssid","label":"I connect to a Wi-Fi network"},{"value":"battery_below","label":"My battery drops below %"},{"value":"geofence","label":"I arrive at my current place"},{"value":"nfc_tag","label":"I tap an NFC sticker"},{"value":"manual","label":"Only when I tap Run"}], st.rtTrig, (v) => { st.rtTrig = v; render(); }));
    if ($("btn-pick-act")) $("btn-pick-act").addEventListener("click", () => openCodedPicker("Cali should...", [{ value: "stealth_quiet", label: "Turn on Dim Night Mode" }, { value: "wake_lan", label: "Wake up my home computer" }, { value: "launch_app", label: "Open an installed app" }, { value: "lan_control", label: "Trigger Home Device button" }, { value: "toggle_torch", label: "Toggle Flashlight (on / off)" }, { value: "set_volume", label: "Set Media Volume %" }, { value: "open_settings", label: "Open Phone Settings (wifi / bluetooth)" }, { value: "webhook", label: "Call custom Webhook URL" }, { value: "cali_prompt", label: "Ask Cali to run a prompt" }, { value: "open_voice", label: "Start a Voice Chat" }, { value: "open_sight", label: "Open Camera Guide" }, { value: "media_play_pause", label: "Play or pause music" }, { value: "set_alarm", label: "Set a morning alarm" }], st.rtAct, async (v) => { st.rtAct = v; render(); if (v === "launch_app" && window.CaliBrain.getInstalledAppsNative) { const r = await window.CaliBrain.getInstalledAppsNative(); if (r && r.ok && r.apps.length) { openCodedPicker("Choose App to Open", r.apps.map((a) => ({ value: a.packageName, label: a.name })), "", (pkg) => { if ($("fl-aval")) $("fl-aval").value = pkg; toast("Selected app"); }); } } }));
    if ($("btn-fl-gps")) $("btn-fl-gps").addEventListener("click", () => { const loc = b.profile.location; if (loc && loc.lat) { st.rtTrig = "geofence"; render(); if ($("fl-tval")) $("fl-tval").value = loc.lat.toFixed(5) + "," + loc.lon.toFixed(5) + ",200"; toast("Filled current location"); } });
    if ($("btn-fl-add")) $("btn-fl-add").addEventListener("click", async () => { const name = ($("fl-name").value || "").trim(); if (!name) return toast("Enter a name"); b.workspace.flows.unshift({ id: "fl_" + Date.now(), name, enabled: true, triggerType: st.rtTrig, triggerValue: $("fl-tval").value.trim(), actionType: st.rtAct, actionValue: $("fl-aval").value.trim(), lastRunAt: null }); await window.CaliVault.seal(); if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground(); render(); toast("Routine added"); });
    vp.querySelectorAll("[data-fl-run]").forEach((x) => x.addEventListener("click", async () => { const r = await window.CaliBrain.runCaliFlow(x.getAttribute("data-fl-run")); toast(r.detail || "Done"); }));
    vp.querySelectorAll("[data-fl-edit]").forEach((x) => x.addEventListener("click", () => openRoutineEditor(x.getAttribute("data-fl-edit"))));
    vp.querySelectorAll("[data-fl-del]").forEach((x) => x.addEventListener("click", () => {
      const fid = x.getAttribute("data-fl-del");
      const hit = (b.workspace.flows || []).find((i) => i.id === fid);
      openConfirmSheet("Delete routine?", "Remove \"" + (hit ? hit.name : "this routine") + "\"?", "Delete", async () => {
        b.workspace.flows = (b.workspace.flows || []).filter((i) => i.id !== fid);
        await window.CaliVault.seal();
        if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground();
        render(); toast("Routine deleted");
      });
    }));
    vp.querySelectorAll("[data-fl-tog]").forEach((x) => x.addEventListener("click", async () => { const f = b.workspace.flows.find((i) => i.id === x.getAttribute("data-fl-tog")); if (f) { f.enabled = !f.enabled; await window.CaliVault.seal(); if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground(); render(); } }));
    if ($("wbg-en")) $("wbg-en").addEventListener("change", async () => { b.workspace.watcherBgEnabled = $("wbg-en").checked; await window.CaliVault.seal(); await window.CaliBrain.syncWatchersToWorkManager(); toast(b.workspace.watcherBgEnabled ? "Auto-check turned on" : "Auto-check paused"); });
    if ($("btn-w-add")) $("btn-w-add").addEventListener("click", async () => { try { await window.CaliBrain.addWebWatcher({ url: $("w-url").value }); render(); toast("Tracking page"); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-w-chk]").forEach((x) => x.addEventListener("click", async () => { toast("Checking page..."); try { const w = await window.CaliBrain.checkWebWatcher(x.getAttribute("data-w-chk")); toast(w.changed ? "Page updated!" : "No changes yet"); render(); } catch (e) { toast(e.message); } }));
    vp.querySelectorAll("[data-w-del]").forEach((x) => x.addEventListener("click", () => { const wid = x.getAttribute("data-w-del"); openConfirmSheet("Remove page alert?", "Stop tracking this webpage for updates?", "Remove", async () => { b.workspace.watchers = b.workspace.watchers.filter((i) => i.id !== wid); await window.CaliVault.seal(); await window.CaliBrain.syncWatchersToWorkManager(); render(); }); }));
    if ($("btn-cnt-go")) $("btn-cnt-go").addEventListener("click", async () => { const r = await window.CaliBrain.searchContactsNative($("cnt-q").value, true); if (r && r.ok) { st.contacts = r.contacts || []; render(); } else toast("Allow Contacts access to search"); });
    if ($("btn-quick-alarm")) $("btn-quick-alarm").addEventListener("click", () => window.CaliBrain.setSystemAlarmNative(7, 0, "Cali Alarm"));

    if ($("btn-key-vis")) $("btn-key-vis").addEventListener("click", () => { st.showKeys = !st.showKeys; render(); });
    if ($("btn-save-k0")) $("btn-save-k0").addEventListener("click", async () => { b.keys.K0 = ($("inp-k0").value || "").trim(); await window.CaliVault.seal(); toast("Primary key saved"); render(); });
    if ($("btn-add-wk")) $("btn-add-wk").addEventListener("click", async () => { const v = ($("inp-new-wk").value || "").trim(); if (!v) return; b.keys.pool.push(v); await window.CaliVault.seal(); toast("Backup key added"); render(); });
    vp.querySelectorAll("[data-rm-wk]").forEach((x) => x.addEventListener("click", () => { const idx = parseInt(x.getAttribute("data-rm-wk"), 10); openConfirmSheet("Remove backup key?", "Remove Backup Key " + (idx + 1) + " from your pool?", "Remove", async () => { b.keys.pool.splice(idx, 1); await window.CaliVault.seal(); render(); toast("Backup key removed"); }); }));
    if ($("btn-det-free")) $("btn-det-free").addEventListener("click", async () => { toast("Refreshing AI connection..."); try { await window.CaliBrain.fetchAvailableModels(b, { freeOnly: true, autoSelect: true }); toast("Connection ready"); render(); } catch (e) { toast(e.message); } });
    if ($("btn-adv-ai")) $("btn-adv-ai").addEventListener("click", () => { st.showAdvAi = !st.showAdvAi; render(); });
    const bindSel = (id, key) => { if ($(id)) $(id).addEventListener("change", async () => { b.profile.models[key] = $(id).value; await window.CaliVault.seal(); toast("Saved"); }); };
    bindSel("sel-chat-p", "chatPrimary"); bindSel("sel-chat-s", "chatSecondary"); bindSel("sel-coder-p", "coderPrimary"); bindSel("sel-voice-p", "voicePrimary");
    if ($("chk-2pass")) $("chk-2pass").addEventListener("change", async () => { b.profile.models.coderTwoPass = $("chk-2pass").checked; st.cvTwoPass = b.profile.models.coderTwoPass; await window.CaliVault.seal(); });
    if ($("btn-save-prov")) $("btn-save-prov").addEventListener("click", async () => { b.keys.emergencyProvider = { enabled: $("ep-en").checked, name: "Backup", baseUrl: $("ep-url").value.trim(), apiKey: $("ep-key").value.trim(), model: $("ep-mod").value.trim() }; if ($("loc-en")) b.keys.localLlm = { enabled: $("loc-en").checked, preferOffline: $("loc-pref").checked, baseUrl: $("loc-url").value.trim(), model: $("loc-mod").value.trim(), apiKey: "" }; await window.CaliVault.seal(); toast("Settings saved"); });
    if ($("btn-test-loc")) $("btn-test-loc").addEventListener("click", async () => { toast("Checking Offline Home AI..."); try { const r = await window.CaliBrain.testLocalLlmConnection(); toast("Connected: " + r.model); } catch (e) { toast(e.message); } });

    vp.querySelectorAll("[data-cmode]").forEach((x) => x.addEventListener("click", async () => { st.colorMode = x.getAttribute("data-cmode"); b.profile.prefs.colorMode = st.colorMode; try { localStorage.setItem("cali_ui_appearance", JSON.stringify({ colorMode: st.colorMode, visualStyle: st.visualStyle, paletteId: st.paletteId })); } catch {} await window.CaliVault.seal(); render(); syncWidgetThemeAndAlerts(b); toast(st.colorMode === "light" ? "Switched to Light Mode" : "Switched to Dark Mode"); }));
    vp.querySelectorAll("[data-vov-style]").forEach((x) => x.addEventListener("click", async () => { st.voiceOverlayStyle = x.getAttribute("data-vov-style"); b.profile.prefs.voiceOverlayStyle = st.voiceOverlayStyle; await window.CaliVault.seal({ skipDiskSync: true }); render(); toast("Voice Overlay updated"); }));
    if ($("btn-pick-wstyle")) $("btn-pick-wstyle").addEventListener("click", () => openCodedPicker("Home Screen Widget Style", [{"value":"unified","label":"Unified Command Deck (Alerts + 2-Tap SOS)"},{"value":"h1_command","label":"01. Cali Command Bar (4x2)"},{"value":"h2_link_hub","label":"02. Cali Link Partner & Shared Hub"},{"value":"h3_core_2x2","label":"03. Living Core Compact (2x2)"},{"value":"h4_slim_dock","label":"04. Ultra-Slim Command Dock (4x1)"},{"value":"h5_brief","label":"05. Executive Daily Brief"},{"value":"h6_split_core","label":"06. Split Core + Action Grid"},{"value":"h7_home_ctrl","label":"07. Home Devices & Routines Deck"},{"value":"h8_shared_list","label":"08. Interactive Shared List Card"},{"value":"h9_hologram","label":"09. Whisper Core Hologram Tile"},{"value":"h10_glass","label":"10. Pure Glass Transparent Widget"}], st.widgetStyle, async (v) => { st.widgetStyle = v; b.profile.prefs.widgetStyle = v; await window.CaliVault.seal({ skipDiskSync: true }); syncWidgetThemeAndAlerts(b); render(); toast("Widget style updated"); }));
    vp.querySelectorAll("[data-vstyle]").forEach((x) => x.addEventListener("click", async () => { st.visualStyle = x.getAttribute("data-vstyle"); b.profile.prefs.visualStyle = st.visualStyle; try { localStorage.setItem("cali_ui_appearance", JSON.stringify({ colorMode: st.colorMode, visualStyle: st.visualStyle, paletteId: st.paletteId })); } catch {} await window.CaliVault.seal(); render(); toast("Style set to " + st.visualStyle); }));
    function syncNativeThemeColors(switchIcon) {
      const p = getPalette();
      if (capPlugins.CaliNative && capPlugins.CaliNative.setAppThemeColors) {
        capPlugins.CaliNative.setAppThemeColors({ paletteId: p.id, pri: p.pri, hi: p.hi, ink: p.ink, elev: p.elev, switchLauncherIcon: Boolean(switchIcon) }).catch(() => {});
      }
    }
    vp.querySelectorAll("[data-pal]").forEach((x) => x.addEventListener("click", async () => {
      st.paletteId = x.getAttribute("data-pal");
      b.profile.prefs.paletteId = st.paletteId;
      await window.CaliVault.seal({ skipDiskSync: true });
      render();
      try { localStorage.setItem("cali_ui_appearance", JSON.stringify({ visualStyle: st.visualStyle, paletteId: st.paletteId })); } catch {}
      await window.CaliVault.seal();
      syncNativeThemeColors(false); syncWidgetThemeAndAlerts(b);
      toast("Theme changed to " + getPalette().name);
    }));
    if ($("btn-ios-refresh")) $("btn-ios-refresh").addEventListener("click", async () => {
      if (capPlugins.CaliNative && capPlugins.CaliNative.triggerSideloadRefresh) {
        const r = await capPlugins.CaliNative.triggerSideloadRefresh({ provider: "sidestore" });
        if (!r || !r.ok) toast((r && r.error) || "Open SideStore or AltStore to refresh");
        else { st.iosRefresh = await capPlugins.CaliNative.getSideloadRefreshStatus(); toast("Opened Wi-Fi refresh"); render(); }
      }
    });
    if ($("btn-ios-mark")) $("btn-ios-mark").addEventListener("click", async () => {
      if (capPlugins.CaliNative && capPlugins.CaliNative.markSideloadRefreshed) {
        st.iosRefresh = await capPlugins.CaliNative.markSideloadRefreshed(); toast("Reset 7-day countdown & reminders"); render();
      }
    });
    if ($("inp-v-import")) $("inp-v-import").addEventListener("change", async (e) => { await handleVaultFilePick(e); if (window.CaliLink) window.CaliLink.disconnectRealtime();
    window.CaliVault.lock(); render(); });
    if ($("btn-open-voiceprint")) $("btn-open-voiceprint").addEventListener("click", openVoiceprintSheet);
    if ($("btn-open-dict")) $("btn-open-dict").addEventListener("click", openDictionarySheet);
    if ($("btn-tog-whisper")) $("btn-tog-whisper").addEventListener("click", async () => { b.profile.prefs.whisperMode = b.profile.prefs.whisperMode === false; await window.CaliVault.seal({ skipDiskSync: true }); render(); toast(b.profile.prefs.whisperMode ? "Whisper Mode on" : "Whisper Mode off"); });
    if ($("btn-tog-wake")) $("btn-tog-wake").addEventListener("click", async () => { b.profile.prefs.wakeWordEnabled = !b.profile.prefs.wakeWordEnabled; await window.CaliVault.seal({ skipDiskSync: true }); syncWakeWordListener(b); render(); toast(b.profile.prefs.wakeWordEnabled ? "In-app Hey Cali enabled" : "In-app Hey Cali off"); });
    if ($("btn-tog-redact")) $("btn-tog-redact").addEventListener("click", async () => { b.profile.prefs.redactionShield = b.profile.prefs.redactionShield === false; await window.CaliVault.seal({ skipDiskSync: true }); render(); toast(b.profile.prefs.redactionShield ? "Secret Redaction Shield on" : "Secret Redaction Shield off"); });
    if ($("btn-enter-guest")) $("btn-enter-guest").addEventListener("click", toggleGuestMode);
    if ($("btn-open-tapo")) $("btn-open-tapo").addEventListener("click", () => { const cams = (b.workspace && b.workspace.cameras) || []; if (cams.length) openCameraViewerSheet(cams[0].id); else openTapoSetupSheet(); });
    if ($("btn-open-automations")) $("btn-open-automations").addEventListener("click", openAutomationsSheet);
    if ($("btn-open-health")) $("btn-open-health").addEventListener("click", openHealthSheet);
    if ($("btn-open-cali-link")) $("btn-open-cali-link").addEventListener("click", () => openCaliLinkSheet("overview"));
    if ($("btn-gist-push")) $("btn-gist-push").addEventListener("click", async () => {
      b.keys.gistSync = { token: ($("gs-tok").value || "").trim(), gistId: ($("gs-id").value || "").trim(), lastSyncAt: (b.keys.gistSync && b.keys.gistSync.lastSyncAt) || null };
      await window.CaliVault.seal({ skipDiskSync: true }); toast("Uploading encrypted vault...");
      try { const r = await window.CaliVault.pushEncryptedGist(); render(); toast("Synced! Slot ID: " + r.gistId.slice(0, 8) + "..."); } catch (e) { toast(e.message); }
    });
    if ($("btn-gist-pull")) $("btn-gist-pull").addEventListener("click", () => {
      b.keys.gistSync = { token: ($("gs-tok").value || "").trim(), gistId: ($("gs-id").value || "").trim(), lastSyncAt: (b.keys.gistSync && b.keys.gistSync.lastSyncAt) || null };
      openDetail("Pull Encrypted Cloud Sync", "Enter your passcode to decrypt the synced backup", '<div class="card stack"><input id="gp-pass" type="password" class="inp" placeholder="Vault passcode..." /><button id="gp-go" type="button" class="btn btn-primary">Pull &amp; Restore</button></div>');
      $("gp-go").onclick = async () => { try { await window.CaliVault.pullEncryptedGist($("gp-pass").value); toast("Vault synced from cloud!"); closeDetail(); } catch (e) { toast(e.message); } };
    });
    if ($("btn-v-export")) $("btn-v-export").addEventListener("click", async () => { try { const r = await window.CaliVault.exportToDeviceAndShare(); toast("Saved backup to " + r.path); } catch (e) { toast(e.message); } });
    if ($("inp-v-diff")) $("inp-v-diff").addEventListener("change", async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; try { openVaultDiffDetail(JSON.parse(await f.text())); } catch { toast("Invalid backup file"); } e.target.value = ""; });
    if ($("btn-v-rot")) $("btn-v-rot").addEventListener("click", openRotatePassDetail);
    if ($("btn-v-bio")) $("btn-v-bio").addEventListener("click", async () => { try { if (b.profile.prefs.biometricEnabled) { await window.CaliVault.disableBiometricUnlock(); toast("Turned off"); } else { await window.CaliVault.enableBiometricUnlock(); toast("Fingerprint / Face ID turned on"); } render(); } catch (e) { toast(e.message); } });
    vp.querySelectorAll("[data-sh]").forEach((x) => x.addEventListener("click", async () => { await window.CaliVault.setPrivacyShieldMode(x.getAttribute("data-sh")); toast("Updated"); render(); }));
    if ($("btn-pick-lang")) $("btn-pick-lang").addEventListener("click", () => openCodedPicker("Preferred Language", [{"value":"English","label":"English (Default)"},{"value":"Filipino","label":"Filipino"},{"value":"Taglish","label":"Taglish (English + Filipino)"}], b.profile.languagePref || "English", async (v) => { b.profile.languagePref = v; await window.CaliVault.seal(); toast("Language set to " + v); render(); }));
    vp.querySelectorAll("[data-tscale]").forEach((x) => x.addEventListener("click", async () => { b.profile.prefs.textScale = x.getAttribute("data-tscale"); await window.CaliVault.seal({ skipDiskSync: true }); render(); }));
    vp.querySelectorAll("[data-rmotion]").forEach((x) => x.addEventListener("click", async () => { b.profile.prefs.reducedMotion = x.getAttribute("data-rmotion"); await window.CaliVault.seal({ skipDiskSync: true }); render(); }));
    if ($("btn-lock-bar-tog")) $("btn-lock-bar-tog").addEventListener("click", async () => {
      b.profile.prefs.lockDeckEnabled = b.profile.prefs.lockDeckEnabled === false;
      await window.CaliVault.seal({ skipDiskSync: true });
      if (b.profile.prefs.lockDeckEnabled && window.CaliBrain.requestNotificationPermission) await window.CaliBrain.requestNotificationPermission().catch(() => {});
      if (capPlugins.CaliNative && capPlugins.CaliNative.setLockScreenControlCard) {
        await capPlugins.CaliNative.setLockScreenControlCard({ enabled: Boolean(b.profile.prefs.lockDeckEnabled), title: st.greeting || "Cali Standing By", sub: "Tap for Voice, Chat or Link" });
      }
      render(); toast(b.profile.prefs.lockDeckEnabled ? "Lock Screen Control Bar enabled" : "Lock Screen Control Bar off");
    });
    vp.querySelectorAll("[data-hmod]").forEach((btn) => btn.addEventListener("click", async () => { const k = btn.getAttribute("data-hmod"); b.profile.prefs.homeModules = Object.assign({ showLiveMap: true, showMediaStrip: true, showQuickDock: true, showLivePulse: false }, b.profile.prefs.homeModules || {}); b.profile.prefs.homeModules[k] = !b.profile.prefs.homeModules[k]; await window.CaliVault.seal({ skipDiskSync: true }); render(); toast("Home layout updated"); }));
    if ($("btn-hc-tog")) $("btn-hc-tog").addEventListener("click", async () => { b.profile.prefs.highContrast = !b.profile.prefs.highContrast; await window.CaliVault.seal({ skipDiskSync: true }); render(); });
    if ($("btn-diag-copy")) $("btn-diag-copy").addEventListener("click", async () => { const d = window.CaliBrain.generateSanitizedDiagnostics ? window.CaliBrain.generateSanitizedDiagnostics() : "{}"; await window.CaliBrain.copyToClipboardNative(d); toast("Copied sanitized diagnostics (zero secrets)"); });
    if ($("btn-hb-now")) $("btn-hb-now").addEventListener("click", async () => { toast("Checking proactive heartbeat..."); const r = await window.CaliBrain.runProactiveHeartbeat({ force: true }); toast(r.status === "nudge" ? ("New note on Home: " + r.card.title) : ("All quiet (" + (r.reason || "nothing urgent") + ")")); render(); });
    if ($("btn-v-lock")) $("btn-v-lock").addEventListener("click", () => openConfirmSheet("Lock Cali now?", "You will need Fingerprint, Face ID, or your passcode to unlock.", "Lock Cali", async () => { lockNow(); }));
    if ($("btn-v-onboard")) $("btn-v-onboard").addEventListener("click", () => openConfirmSheet("Replay onboarding?", "This will lock your current session and start the welcome interview.", "Replay Intro", async () => { st.authMode = "onboard"; resetInterview(); window.CaliVault.lock(); render(); }));
    if ($("btn-save-rel-repo")) $("btn-save-rel-repo").addEventListener("click", async () => { b.profile.prefs.releaseRepo = ($("inp-rel-repo").value || "").trim(); await window.CaliVault.seal(); toast("Release source saved"); });
    if ($("btn-save-ota-url")) $("btn-save-ota-url").addEventListener("click", async () => { b.profile.prefs.otaBaseUrl = ($("inp-ota-url").value || "").trim(); await window.CaliVault.seal({ skipDiskSync: true }); toast("Update URL saved"); });
    if ($("btn-upd-chk")) $("btn-upd-chk").addEventListener("click", async () => {
      toast("Checking for in-app updates...");
      try {
        const u = await window.CaliBrain.checkHybridUpdate(APP_VERSION);
        if (!u || !u.hasUpdate) {
          toast((u && u.note) || ('You are on Cali v' + APP_VERSION));
          return;
        }
        const opts = [];
        if (u.hasWebOta) opts.push({ value: "web_ota", label: "Install In-App Now (v" + u.latestVersion + " • ~3s)" });
        if (u.hasNativeUpdate && u.nativeAssetUrl) {
          opts.push({ value: "native_dl", label: isIos ? ("Download Package v" + u.latestNativeVersion + " & Share") : ("Download APK v" + u.latestNativeVersion + " to Downloads") });
        } else if (u.hasNativeUpdate) {
          opts.push({ value: "need_token", label: "Native v" + u.latestNativeVersion + " (" + (u.nativeNote || "Enter Release Source or check token repo scope") + ")" });
        }
        openCodedPicker("Update Available (v" + u.latestVersion + ")", opts, "", async (choice) => {
          if (choice === "web_ota") {
            toast("Downloading & verifying SHA-256 update...");
            try {
              await window.CaliBrain.installWebOtaNow(u);
              toast("Updated to v" + u.latestVersion + "! Reloading...");
              setTimeout(() => { try { window.location.reload(); } catch {} }, 400);
            } catch (err) { toast(err.message); }
          } else if (choice === "native_dl") {
            toast(isIos ? "Downloading package..." : "Downloading APK to Downloads...");
            try {
              const r = await window.CaliBrain.downloadNativeUpdateInApp(u);
              toast(isIos ? "Package ready — choose installer in Share Sheet" : ("Saved to " + r.path + " — tap in Files to install"));
            } catch (err) { toast(err.message); }
          } else if (choice === "need_token") {
            toast(u.nativeNote || "Enter Release Source (owner/repo) in Settings -> Privacy and ensure your token has repo scope");
          }
        });
      } catch (e) { toast(e.message); }
    });
  }

  async function loadGithubCatalog() {
    st.ghLoading = true; render();
    try { st.ghItems = await window.CaliBrain.fetchAgencyAgentsCatalog(st.ghDiv); } catch (e) { toast(e.message); st.ghItems = []; }
    st.ghLoading = false; render();
  }

  function openChat() { st.chatOpen = true; $("overlay-chat").classList.remove("hidden"); renderChatFeed(); }
  function closeChat() { if (st.popupMode) { window.CaliBrain.closePopupIfActive(); return; } st.chatOpen = false; $("overlay-chat").classList.add("hidden"); render(); }

  function renderChatFeed() {
    const thread = window.CaliVault.getActiveChat(); if (!thread) return;
    $("chat-thread-title").textContent = thread.title || "Chat";
    const feed = $("chat-feed");
    const starters = ["Summarize my day", "Build a sleek timer app", "Check something with Camera"];
    const _actArt = window.CaliBrain.getActiveCanvasArtifact ? window.CaliBrain.getActiveCanvasArtifact() : null;
    const _artBanner = _actArt ? '<div class="active-canvas-banner"><span class="truncate">Editing project: <strong>' + esc(_actArt.title) + '</strong></span><div class="flex gap-1"><button id="btn-open-pin-cv" type="button" class="btn btn-sm btn-primary" style="min-height:28px;padding:0 10px;">Preview</button><button id="btn-unpin-cv" type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;">&times;</button></div></div>' : "";
    const msgsHtml = thread.messages.length ? thread.messages.map((m) => {
      const imgHtml = m.image ? '<div class="peek-thumb-bar" style="margin-bottom:6px;"><img src="' + esc(m.image) + '" alt="Photo" /><div class="sub-txt truncate">Attached photo</div></div>' : "";
      const bodyHtml = m.role === "user" ? esc(m.text) : formatChatMarkdown(m.text); const artBtn = m.artifactId ? '<div style="margin-top:8px;"><button type="button" class="btn btn-sm btn-primary" data-open-chat-art="' + esc(m.artifactId) + '">Open in Live Preview</button></div>' : ""; return '<div class="bubble ' + (m.role === "user" ? "bubble-user" : "bubble-cali") + '">' + imgHtml + bodyHtml + artBtn + (m.ctxNote ? '<div class="ctx-pill">Applied: ' + esc(m.ctxNote) + '</div>' : "") + (m.isError ? '<div style="margin-top:6px;"><button type="button" class="btn btn-sm btn-soft" data-retry-last="1">Try Again</button></div>' : "") + '</div>';
    }).join("") : '<div class="card stack" style="margin:auto 0;text-align:center;"><div class="s-title">How can I help?</div><p class="sub-txt">Your chats stay encrypted on your device.</p><div class="flex wrap justify-center gap-15" style="padding-top:4px;">' + starters.map((s) => '<button type="button" class="btn btn-sm btn-soft" data-starter="' + esc(s) + '">' + esc(s) + '</button>').join("") + '</div></div>';
    const thinkingHtml = st.chatLoading
      ? '<div id="inline-thinking-bubble" class="thinking-bubble" role="status" aria-live="polite"><div class="thinking-bars" aria-hidden="true"><span></span><span></span><span></span></div><span id="inline-thinking-text" class="thinking-shimmer">' + esc(st.thinkingLabel || "Thinking...") + '</span></div>'
      : "";
    feed.innerHTML = _artBanner + msgsHtml + thinkingHtml;
    if ($("btn-open-pin-cv")) $("btn-open-pin-cv").onclick = () => { if (_actArt) openCanvas(_actArt.id); };
    if ($("btn-unpin-cv")) $("btn-unpin-cv").onclick = () => { if (window.CaliBrain.setActiveCanvasArtifact) window.CaliBrain.setActiveCanvasArtifact(null); renderChatFeed(); };
    feed.querySelectorAll("[data-retry-last]").forEach((b) => b.addEventListener("click", () => { if (st.lastPrompt) sendChat(st.lastPrompt); }));
    feed.querySelectorAll("[data-open-chat-art]").forEach((b) => b.addEventListener("click", () => openCanvas(b.getAttribute("data-open-chat-art"))));
    feed.querySelectorAll("[data-starter]").forEach((b) => b.addEventListener("click", () => sendChat(b.getAttribute("data-starter"))));
    feed.scrollTop = feed.scrollHeight;

    const sendBtn = $("btn-chat-send");
    if (sendBtn) {
      sendBtn.classList.toggle("btn-stop-mode", st.chatLoading);
      sendBtn.setAttribute("aria-label", st.chatLoading ? "Stop generating" : "Send");
      sendBtn.innerHTML = st.chatLoading
        ? '<svg class="ic ic-sm" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></svg>'
        : '<svg class="ic ic-sm" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
    }

    $("chat-chips").innerHTML = st.chatChips.map((c) => '<button type="button" class="btn btn-sm btn-soft shrink-0" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join("");
    $("chat-chips").querySelectorAll("[data-chip]").forEach((b) => b.addEventListener("click", () => { const v = b.getAttribute("data-chip"); if (v === "Talk about this (Voice)") openVoiceHud(); else sendChat(v); }));
    const ab = $("chat-attach-bar");
    if (st.attachImg) { ab.classList.remove("hidden"); ab.innerHTML = '<div class="peek-thumb-bar"><img src="' + esc(st.attachImg) + '" /><div class="flex-1 truncate" style="font-size:0.78rem;">' + esc(st.attachName || "Photo") + '</div><button id="btn-rm-att" type="button" class="btn btn-sm btn-danger">Remove</button></div>'; $("btn-rm-att").addEventListener("click", () => { st.attachImg = null; st.attachName = ""; renderChatFeed(); }); }
    else ab.classList.add("hidden");
  }

  async function sendChat(text) {
    const msg = String(text || "").trim(); if ((!msg && !st.attachImg) || st.chatLoading) return;
    st.lastPrompt = msg || "Describe this photo"; st.chatLoading = true; st.chatChips = [];
    const img = st.attachImg; st.attachImg = null; st.attachName = "";
    await window.CaliVault.appendChatMessage({ role: "user", text: st.lastPrompt, image: img || undefined }, { skipDiskSync: true });
    st.thinkingLabel = "Thinking..."; renderChatFeed();
    try {
      const out = await window.CaliBrain.runChatTurn(st.lastPrompt, { environment: st.privacy, imageDataUrl: img || undefined });
      const _ac = out.activeContext; const _ctxNote = _ac && (_ac.rulesCount || (_ac.skillNames && _ac.skillNames.length)) ? ([_ac.rulesCount ? (_ac.rulesCount + " rule" + (_ac.rulesCount > 1 ? "s" : "")) : "", (_ac.skillNames && _ac.skillNames.length) ? _ac.skillNames.join(", ") : ""].filter(Boolean).join(" • ")) : ""; await window.CaliVault.appendChatMessage({ role: "cali", text: (out.response && out.response.message) || "Done.", artifactId: out.artifactId || undefined, ctxNote: _ctxNote });
      st.chatChips = (out.response && Array.isArray(out.response.suggested_replies)) ? out.response.suggested_replies.slice(0, 4) : [];
    } catch (err) {
      await window.CaliVault.appendChatMessage({ role: "cali", text: err.message || "Could not reach AI.", isError: true });
    } finally {
      st.chatLoading = false; st.thinkingLabel = "Thinking..."; renderChatFeed();
    }
  }

  async function handlePendingScreenPeek() {
    if (!window.CaliVault.isUnlocked()) return false;
    const capRes = await window.CaliBrain.consumeScreenPeekNative();
    if (!capRes || !capRes.hasCapture) return false;
    openChat();
    const isShare = capRes.sourcePackage === "share_sheet";
    const label = isShare ? (capRes.screenText ? ("Shared to Cali:\n" + String(capRes.screenText).slice(0, 260)) : "Shared photo") : "Screen Capture";
    await window.CaliVault.appendChatMessage({ role: "user", text: label, image: capRes.imageDataUrl || undefined }, { skipDiskSync: true });
    st.chatLoading = true; st.thinkingLabel = "Looking at your screen..."; renderChatFeed();
    try {
      const out = await window.CaliBrain.analyzeScreenPeek(capRes);
      st.lastPeekContext = { summary: out.message, text: String(capRes.screenText || "").slice(0, 800), at: Date.now() };
      await window.CaliVault.appendChatMessage({ role: "cali", text: out.message });
      st.chatChips = ["Talk about this (Voice)", ...(out.chips || [])].slice(0, 4);
    } catch (err) {
      await window.CaliVault.appendChatMessage({ role: "cali", text: err.message, isError: true });
    } finally {
      st.chatLoading = false; st.thinkingLabel = "Thinking..."; renderChatFeed();
    }
    return true;
  }

  function renderHistory() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const chats = b.workspace.chats || [], curId = b.workspace.activeChatId;
    $("history-body").innerHTML = chats.map((c) => '<div class="row-item"><button type="button" data-sel-cht="' + esc(c.id) + '" class="flex-1" style="text-align:left;"><div style="font-size:13px;font-weight:500;" class="truncate">' + esc(c.title) + (c.id === curId ? " • Open" : "") + '</div><div class="sub-txt">' + (c.messages ? c.messages.length : 0) + ' messages</div></button><button type="button" data-del-cht="' + esc(c.id) + '" class="btn btn-sm btn-danger">Delete</button></div>').join("");
    $("history-body").querySelectorAll("[data-sel-cht]").forEach((x) => x.addEventListener("click", async () => { await window.CaliVault.selectChatThread(x.getAttribute("data-sel-cht")); st.historyOpen = false; $("overlay-history").classList.add("hidden"); renderChatFeed(); }));
    $("history-body").querySelectorAll("[data-del-cht]").forEach((x) => x.addEventListener("click", () => { const cid = x.getAttribute("data-del-cht"); openConfirmSheet("Delete conversation?", "This encrypted chat thread will be permanently removed.", "Delete Chat", async () => { await window.CaliVault.deleteChatThread(cid); renderHistory(); renderChatFeed(); toast("Conversation deleted"); }); }));
  }

  function openCanvas(artId) { st.cvOpen = true; st.cvArtId = artId; st.cvMode = "preview"; if (window.CaliBrain.setActiveCanvasArtifact) window.CaliBrain.setActiveCanvasArtifact(artId); $("overlay-canvas").classList.remove("hidden"); renderCanvasStage(); }
  function closeCanvas() { st.cvOpen = false; $("overlay-canvas").classList.add("hidden"); render(); }

  function renderCanvasStage() {
    const b = window.CaliVault.getBrain(), art = b && (b.workspace.artifacts || []).find((a) => a.id === st.cvArtId);
    if (!art) return closeCanvas();
    const fmt = String(art.format || "md").toLowerCase(), isHtml = fmt === "html" || fmt === "htm" || fmt === "svg" || /^\s*<(!DOCTYPE|html|svg)/i.test(art.content || "");
    $("cv-title").textContent = art.title; $("cv-meta").textContent = isHtml ? "Interactive Preview" : "Document";
    $("btn-cv-save").classList.toggle("hidden", st.cvMode !== "code" || art.is_image);
    document.querySelectorAll("[data-cv-mode]").forEach((x) => x.classList.toggle("active", x.getAttribute("data-cv-mode") === st.cvMode));
    const stage = $("cv-stage");
    if (st.cvMode === "preview") {
      if (art.is_image) stage.innerHTML = '<div style="padding:14px;text-align:center;"><img src="' + esc(art.content) + '" style="max-width:100%;border-radius:14px;" /></div>';
      else if (isHtml) {
        stage.innerHTML = ""; const ifr = document.createElement("iframe"); ifr.className = "cv-iframe"; ifr.setAttribute("sandbox", "allow-scripts allow-forms allow-modals");
        const cleanContent = window.CaliBrain.stripAllCodeFences ? window.CaliBrain.stripAllCodeFences(art.content, fmt) : art.content;
        ifr.srcdoc = fmt === "svg" ? ('<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#0E0E14;">' + cleanContent + "</body></html>") : cleanContent;
        stage.appendChild(ifr);
      } else if (fmt === "csv" || fmt === "xlsx" || fmt === "xls") {
        const rows = String(art.content || "").trim().split(/\r?\n/).map((r) => r.split(","));
        const head = rows[0] || [], bodyRows = rows.slice(1);
        stage.innerHTML = '<div class="cv-table-wrap"><table class="cv-table"><thead><tr>' + head.map((c) => "<th>" + esc(c.replace(/^"|"$/g, "")) + "</th>").join("") + '</tr></thead><tbody>' + bodyRows.map((r) => "<tr>" + r.map((c) => "<td>" + esc(c.replace(/^"|"$/g, "")) + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
      } else if (fmt === "json") {
        let pretty = art.content || ""; try { pretty = JSON.stringify(JSON.parse(pretty), null, 2); } catch {}
        stage.innerHTML = '<pre class="cv-code" style="margin:0;">' + esc(pretty) + "</pre>";
      } else {
        const safe = esc(art.content || "").replace(/^### (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h2>$1</h2>").replace(/^# (.+)$/gm, "<h1>$1</h1>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br/>");
        stage.innerHTML = '<div class="md-view">' + safe + '</div>';
      }
    } else if (st.cvMode === "code") { stage.innerHTML = '<textarea id="cv-ed" class="cv-code"></textarea>'; $("cv-ed").value = art.content || ""; }
    else {
      const hist = art.history || [];
      if (!hist.length) stage.innerHTML = '<div class="md-view"><p class="sub-txt">No earlier versions saved yet.</p></div>';
      else {
        const diff = window.CaliBrain.computeLineDiff(hist[0].content, art.content);
        stage.innerHTML = '<div class="overlay-body"><div class="flex justify-between items-center"><span class="sub-txt">Previous version</span><button id="btn-cv-rest" type="button" class="btn btn-sm btn-primary">Restore</button></div><pre class="diff-pre">' + diff.map((d) => '<span class="diff-' + d.type + '">' + (d.type === "add" ? "+ " : (d.type === "del" ? "- " : "  ")) + esc(d.text) + '</span>').join("") + '</pre></div>';
        $("btn-cv-rest").addEventListener("click", async () => { await window.CaliBrain.restoreArtifactSnapshot(art.id, 0); st.cvMode = "preview"; renderCanvasStage(); toast("Restored"); });
      }
    }
    const skills = (b.workspace && b.workspace.skills) || [];
    $("cv-skill-strip").innerHTML = '<button id="cv-2p" type="button" class="btn btn-sm ' + (st.cvTwoPass ? "btn-primary" : "") + ' shrink-0">Double-Check: ' + (st.cvTwoPass ? "On" : "Off") + '</button><button type="button" class="btn btn-sm ' + (!st.cvSkill ? "btn-primary" : "") + ' shrink-0" data-cv-sk="">Auto</button>' + skills.slice(0, 6).map((sk) => '<button type="button" class="btn btn-sm ' + (st.cvSkill === sk.slug ? "btn-primary" : "") + ' shrink-0" data-cv-sk="' + esc(sk.slug) + '">' + esc(sk.name) + '</button>').join("");
    $("cv-2p").addEventListener("click", () => { st.cvTwoPass = !st.cvTwoPass; renderCanvasStage(); });
    $("cv-skill-strip").querySelectorAll("[data-cv-sk]").forEach((x) => x.addEventListener("click", () => { st.cvSkill = x.getAttribute("data-cv-sk") || ""; renderCanvasStage(); }));
  }

  function openDetail(title, sub, html) { st.detailOpen = true; $("detail-title").textContent = title; $("detail-sub").textContent = sub || ""; $("detail-body").innerHTML = html; $("overlay-detail").classList.remove("hidden"); }
  function closeDetail() { if (window.CaliPulseScanner) window.CaliPulseScanner.stop(); if (window.__caliMapCtrl) { try { window.__caliMapCtrl.destroy(); } catch {} window.__caliMapCtrl = null; } st.detailOpen = false; $("overlay-detail").classList.add("hidden"); render(); }

  function openConfirmSheet(title, message, confirmLabel, onConfirm) {
    const root = $("overlay-picker"); if (!root) return;
    root.classList.remove("hidden");
    root.setAttribute("role", "alertdialog");
    root.setAttribute("aria-modal", "true");
    root.innerHTML = '<div class="confirm-card tap-guarded" id="cf-card"><div class="grab-handle"></div><div class="s-title">' + esc(title) + '</div><p class="sub-txt">' + esc(message) + '</p><div class="confirm-actions"><button id="cf-cancel" type="button" class="btn">Cancel</button><button id="cf-ok" type="button" class="btn btn-danger">' + esc(confirmLabel || "Confirm") + '</button></div></div>';

    setTimeout(() => { const c = $("cf-card"); if (c) c.classList.remove("tap-guarded"); }, 320);
    const closeCf = () => { root.classList.add("hidden"); root.innerHTML = ""; root.removeAttribute("role"); };
    root.onclick = (e) => { if (e.target === root) closeCf(); };
    $("cf-cancel").onclick = closeCf;
    $("cf-ok").onclick = async () => { closeCf(); await onConfirm(); };
  }

  function closeCoreNodeBottomSheet() {
    const el = $("core-node-sheet");
    if (el) {
      el.classList.remove("open");
      el.setAttribute("aria-hidden", "true");
      if (el.parentElement) el.parentElement.classList.remove("sheet-open");
    }
    if (window.CaliHarmonicCore && window.CaliHarmonicCore.setSelected) {
      window.CaliHarmonicCore.setSelected(null);
    }
  }

  function openCoreNodeBottomSheet(nodeId) {
    const b = window.CaliVault.getBrain();
    const n = b && b.memory_core && (b.memory_core.nodes || []).find((x) => x.id === nodeId);
    const el = $("core-node-sheet");
    if (!n || !el) return;
    if (window.CaliHarmonicCore && window.CaliHarmonicCore.setSelected) {
      window.CaliHarmonicCore.setSelected(n.id);
    }
    const edges = (b.memory_core && b.memory_core.edges) || [];
    const linkedIds = [];
    edges.forEach((e) => {
      if (e.source_id === n.id && !linkedIds.includes(e.target_id)) linkedIds.push(e.target_id);
      else if (e.target_id === n.id && !linkedIds.includes(e.source_id)) linkedIds.push(e.source_id);
    });
    const linkedNodes = linkedIds
      .map((lid) => (b.memory_core.nodes || []).find((x) => x.id === lid))
      .filter(Boolean)
      .slice(0, 6);

    el.innerHTML = [
      '<div id="cns-handle" class="core-sheet-handle-area"><div class="core-sheet-handle"></div></div>',
      '<div class="flex items-start justify-between gap-2">',
      '  <div class="flex-1" style="min-width:0;">',
      '    <div class="flex items-center gap-15" style="margin-bottom:4px;">',
      '      <span class="pill">' + esc(n.category || "memory") + '</span>',
      '      <span class="pill ' + (n.scope === "shared" ? "pill-ok" : "") + '">' + (n.scope === "shared" ? "Shared" : "Private") + '</span>',
      '    </div>',
      '    <input id="cns-title" class="core-sheet-title-inp" value="' + esc(n.value || "") + '" placeholder="Memory summary..." />',
      '  </div>',
      '  <button id="cns-close" type="button" class="btn btn-icon" aria-label="Close" style="min-width:34px;min-height:34px;width:34px;height:34px;"><svg class="ic ic-xs" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg></button>',
      '</div>',
      '<textarea id="cns-detail" class="inp" style="height:74px;padding:9px 11px;resize:none;" placeholder="Add notes or context...">' + esc(n.details || "") + '</textarea>',
      (linkedNodes.length ? '<div class="flex gap-15 no-scroll" style="overflow-x:auto;">' + linkedNodes.map((lm) => '<button type="button" class="btn btn-sm btn-soft shrink-0" data-cns-hop="' + esc(lm.id) + '">' + esc(String(lm.value || "").slice(0, 18)) + '</button>').join("") + '</div>' : ''),
      '<div id="cns-actions" class="grid-3 tap-guarded">',
      '  <button id="cns-scope" type="button" class="btn btn-sm btn-soft">' + (n.scope === "shared" ? "Make Private" : "Share") + '</button>',
      '  <button id="cns-save" type="button" class="btn btn-sm btn-primary">Save</button>',
      '  <button id="cns-del" type="button" class="btn btn-sm btn-danger">Forget</button>',
      '</div>',
      '<div id="cns-confirm" class="core-sheet-confirm hidden">',
      '  <span style="font-size:0.75rem;font-weight:500;">Forget this memory?</span>',
      '  <div class="flex gap-15 shrink-0"><button id="cns-cf-no" type="button" class="btn btn-sm">Cancel</button><button id="cns-cf-yes" type="button" class="btn btn-sm btn-danger">Forget</button></div>',
      '</div>'
    ].join("");

    el.setAttribute("aria-hidden", "false");
    el.classList.add("open");
    if (el.parentElement) el.parentElement.classList.add("sheet-open");

    setTimeout(() => { const w = $("cns-actions"); if (w) w.classList.remove("tap-guarded"); }, 320);

    let swipeY = 0;
    const hnd = $("cns-handle");
    if (hnd) {
      hnd.onpointerdown = (e) => { swipeY = e.clientY; };
      hnd.onpointerup = (e) => { if (e.clientY - swipeY > 24) closeCoreNodeBottomSheet(); };
    }
    if ($("cns-close")) $("cns-close").onclick = closeCoreNodeBottomSheet;
    el.querySelectorAll("[data-cns-hop]").forEach((btn) => {
      btn.onclick = () => openCoreNodeBottomSheet(btn.getAttribute("data-cns-hop"));
    });
    if ($("cns-scope")) $("cns-scope").onclick = async () => {
      n.scope = n.scope === "shared" ? "personal" : "shared";
      await window.CaliVault.seal();
      toast(n.scope === "shared" ? "Marked Shared" : "Marked Private");
      openCoreNodeBottomSheet(n.id);
    };
    if ($("cns-save")) $("cns-save").onclick = async () => {
      n.value = ($("cns-title").value || "").trim() || n.value;
      n.details = ($("cns-detail").value || "").trim();
      await window.CaliVault.seal();
      toast("Memory updated");
      closeCoreNodeBottomSheet();
    };
    if ($("cns-del")) $("cns-del").onclick = () => {
      const cf = $("cns-confirm");
      if (cf) cf.classList.remove("hidden");
    };
    if ($("cns-cf-no")) $("cns-cf-no").onclick = () => {
      const cf = $("cns-confirm");
      if (cf) cf.classList.add("hidden");
    };
    if ($("cns-cf-yes")) $("cns-cf-yes").onclick = async () => {
      b.memory_core.nodes = (b.memory_core.nodes || []).filter((x) => x.id !== n.id);
      await window.CaliVault.seal();
      toast("Memory forgotten");
      closeCoreNodeBottomSheet();
      const pill = document.querySelector(".whisper-core-full .core-pill-btn");
      if (pill) pill.textContent = b.memory_core.nodes.length + " Memories";
    };
  }

  function openNodeDetail(nodeId) {
    const b = window.CaliVault.getBrain(), n = b && b.memory_core.nodes.find((x) => x.id === nodeId); if (!n) return;

    openDetail(n.value, n.scope === "shared" ? "Shared with Cali Apps" : "Private Memory", [
      '<div class="card stack">',
      '  <label class="stack" style="gap:4px;"><span class="sub-txt">Summary</span><input id="nd-val" class="inp" value="' + esc(n.value) + '" /></label>',
      '  <label class="stack" style="gap:4px;"><span class="sub-txt">Notes</span><textarea id="nd-det" class="inp" style="height:110px;padding:10px;">' + esc(n.details || "") + '</textarea></label>',
      '</div>',
      '<div id="nd-actions-wrap" class="card stack tap-guarded" style="margin-top:auto;">',
      '  <div class="grid-2"><button id="nd-scope" type="button" class="btn btn-soft">' + (n.scope === "shared" ? "Shared" : "Private") + '</button><button id="nd-save" type="button" class="btn btn-primary">Save</button></div>',
      '  <button id="nd-del" type="button" class="btn btn-danger w-full">Forget This Memory</button>',
      '</div>'
    ].join(""));
    setTimeout(() => { const w = $("nd-actions-wrap"); if (w) w.classList.remove("tap-guarded"); }, 350);
    $("nd-scope").addEventListener("click", async () => { n.scope = n.scope === "shared" ? "personal" : "shared"; await window.CaliVault.seal(); openNodeDetail(n.id); });
    $("nd-save").addEventListener("click", async () => { n.value = $("nd-val").value.trim() || n.value; n.details = $("nd-det").value.trim(); await window.CaliVault.seal(); toast("Memory updated"); closeDetail(); });
    $("nd-del").addEventListener("click", () => {
      openConfirmSheet("Forget this memory?", '"' + n.value + '" will be removed from Cali\'s Memory Core.', "Forget", async () => {
        b.memory_core.nodes = b.memory_core.nodes.filter((x) => x.id !== n.id);
        await window.CaliVault.seal();
        toast("Memory forgotten");
        closeDetail();
      });
    });
  }

  function openRoutineEditor(flowId) {
    const b = window.CaliVault.getBrain();
    const f = b && (b.workspace.flows || []).find((x) => x.id === flowId);
    if (!f) return;
    const trigList = [
      { value: "wifi_ssid", label: "I connect to a Wi-Fi network" },
      { value: "battery_below", label: "My battery drops below %" },
      { value: "geofence", label: "I arrive at my current place" },
      { value: "nfc_tag", label: "I tap an NFC sticker" },
      { value: "manual", label: "Only when I tap Run" }
    ];
    const actList = [
      { value: "stealth_quiet", label: "Turn on Dim Night Mode" },
      { value: "wake_lan", label: "Wake up my home computer" },
      { value: "open_voice", label: "Start a Voice Chat" },
      { value: "open_sight", label: "Open Camera Guide" },
      { value: "media_play_pause", label: "Play or pause music" },
      { value: "set_alarm", label: "Set a morning alarm" }, { value: "launch_app", label: "Open an installed app" }, { value: "lan_control", label: "Trigger Home Device button" }, { value: "toggle_torch", label: "Toggle Flashlight (on / off)" }, { value: "set_volume", label: "Set Media Volume %" }, { value: "open_settings", label: "Open Phone Settings (wifi / bluetooth)" }, { value: "webhook", label: "Call custom Webhook URL" }, { value: "cali_prompt", label: "Ask Cali to run a prompt" }
    ];
    let eTrig = f.triggerType || "manual";
    let eAct = f.actionType || "stealth_quiet";
    const draw = () => {
      openDetail("Edit Routine", f.name, [
        '<div class="card stack">',
        '  <label class="stack" style="gap:4px;"><span class="sub-txt">Routine Name</span><input id="er-name" class="inp" value="' + esc(f.name) + '" /></label>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">When this happens...</span><button id="er-pick-trig" type="button" class="select-btn"><span>' + esc((trigList.find((x) => x.value === eTrig) || trigList[0]).label) + '</span><span>▾</span></button></div>',
        '  <label class="stack" style="gap:4px;"><span class="sub-txt">Trigger Detail (Wi-Fi name / Battery % / GPS)</span><input id="er-tval" class="inp" value="' + esc(f.triggerValue || "") + '" /></label>',
        '  <div class="stack" style="gap:4px;"><span class="sub-txt">Cali should...</span><button id="er-pick-act" type="button" class="select-btn"><span>' + esc((actList.find((x) => x.value === eAct) || actList[0]).label) + '</span><span>▾</span></button></div>',
        '  <label class="stack" style="gap:4px;"><span class="sub-txt">Action Detail (MAC / Alarm HH:MM)</span><input id="er-aval" class="inp" value="' + esc(f.actionValue || "") + '" /></label>',
        '  <button id="er-save" type="button" class="btn btn-primary w-full">Save Changes</button>',
        '  <button id="er-del" type="button" class="btn btn-danger w-full">Delete Routine</button>',
        '</div>'
      ].join(""));
      $("er-pick-trig").onclick = () => openCodedPicker("When this happens...", trigList, eTrig, (v) => { eTrig = v; draw(); });
      $("er-pick-act").onclick = () => openCodedPicker("Cali should...", actList, eAct, (v) => { eAct = v; draw(); });
      $("er-save").onclick = async () => {
        f.name = ($("er-name").value || "").trim() || f.name;
        f.triggerType = eTrig;
        f.triggerValue = ($("er-tval").value || "").trim();
        f.actionType = eAct;
        f.actionValue = ($("er-aval").value || "").trim();
        await window.CaliVault.seal();
        if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground();
        toast("Routine updated");
        closeDetail();
      };
      $("er-del").onclick = () => {
        openConfirmSheet("Delete routine?", 'Remove "' + f.name + '"?', "Delete", async () => {
          b.workspace.flows = b.workspace.flows.filter((x) => x.id !== f.id);
          await window.CaliVault.seal();
          if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground();
          toast("Routine deleted");
          closeDetail();
        });
      };
    };
    draw();
  }

  let _navWatchId = null;
  let _navVoiceEnabled = false;
  let _lastSpokenStep = -1;
  let _lastRerouteTs = 0;
  let _liveHeadingDeg = null;
  let _liveSpeedKmh = 0;

  function haversineMNav(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function bearingDeg(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
    const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function stopLiveNavigationWatch() {
    if (_navWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(_navWatchId); } catch {}
    }
    _navWatchId = null;
    _lastSpokenStep = -1;
  }

  function getTurnArrowSvg(mod) {
    const m = String(mod || "").toLowerCase();
    if (m.includes("left")) return '<svg class="ic" viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
    if (m.includes("right")) return '<svg class="ic" viewBox="0 0 24 24"><path d="M15 14l5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>';
    return '<svg class="ic" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  }

  function updateNavBannerUi(b) {
    const banner = $("fsmap-nav-banner");
    if (!banner) return;
    const lc = (b && b.workspace && b.workspace.cali_link) || {};
    const trip = lc.activeTrip;
    if (!trip) {
      banner.classList.add("hidden");
      return;
    }
    banner.classList.remove("hidden");
    const loc = (b.profile && b.profile.location) || {};
    const lat = Number(loc.lat), lon = Number(loc.lon);
    const steps = Array.isArray(trip.steps) ? trip.steps : [];
    let nextStep = steps[0] || null;
    let stepIdx = 0;
    if (Number.isFinite(lat) && Number.isFinite(lon) && steps.length) {
      let bestD = Infinity, bestI = 0;
      for (let i = 0; i < steps.length; i++) {
        const d = haversineMNav(lat, lon, steps[i].lat, steps[i].lon);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      stepIdx = bestD < 45 && bestI + 1 < steps.length ? (bestI + 1) : bestI;
      nextStep = steps[stepIdx];
    }
    const distToTurn = (nextStep && Number.isFinite(lat)) ? Math.round(haversineMNav(lat, lon, nextStep.lat, nextStep.lon)) : (nextStep ? nextStep.distanceM : 0);
    const distLbl = distToTurn >= 1000 ? ((distToTurn / 1000).toFixed(1) + " km") : (Math.max(10, distToTurn) + " m");
    const remKm = (Number.isFinite(lat) && Number.isFinite(trip.destLat)) ? (haversineMNav(lat, lon, trip.destLat, trip.destLon) / 1000).toFixed(1) : (trip.distanceKm || "?");
    if ($("fsmap-turn-icon")) $("fsmap-turn-icon").innerHTML = getTurnArrowSvg(nextStep && nextStep.modifier);
    if ($("fsmap-turn-dist")) $("fsmap-turn-dist").textContent = distLbl + (nextStep ? (" • " + nextStep.instruction) : (" • To " + trip.destination));
    if ($("fsmap-turn-road")) $("fsmap-turn-road").textContent = remKm + " km left" + (trip.etaMin ? (" • ~" + trip.etaMin + " min") : "") + (_liveSpeedKmh > 2 ? (" • " + Math.round(_liveSpeedKmh) + " km/h") : "");

    if (_navVoiceEnabled && nextStep && stepIdx !== _lastSpokenStep && distToTurn <= 350) {
      _lastSpokenStep = stepIdx;
      try {
        if (window.speechSynthesis) {
          const u = new SpeechSynthesisUtterance("In " + distLbl + ", " + nextStep.instruction);
          window.speechSynthesis.speak(u);
        }
      } catch {}
    }
  }

  function startLiveNavigationWatch(b, onTick) {
    stopLiveNavigationWatch();
    if (!navigator.geolocation) return;
    _navWatchId = navigator.geolocation.watchPosition(async (pos) => {
      const coords = pos && pos.coords;
      if (!coords || !b || !b.profile) return;
      const prevLat = Number(b.profile.location && b.profile.location.lat);
      const prevLon = Number(b.profile.location && b.profile.location.lon);
      b.profile.location = Object.assign({}, b.profile.location || {}, {
        lat: Number(coords.latitude.toFixed(6)),
        lon: Number(coords.longitude.toFixed(6)),
        updatedAt: new Date().toISOString()
      });
      if (Number.isFinite(coords.heading) && coords.heading >= 0) {
        _liveHeadingDeg = coords.heading;
      } else if (Number.isFinite(prevLat) && Number.isFinite(prevLon) && haversineMNav(prevLat, prevLon, coords.latitude, coords.longitude) > 5) {
        _liveHeadingDeg = bearingDeg(prevLat, prevLon, coords.latitude, coords.longitude);
      }
      _liveSpeedKmh = Number.isFinite(coords.speed) && coords.speed > 0 ? (coords.speed * 3.6) : 0;

      const trip = b.workspace && b.workspace.cali_link && b.workspace.cali_link.activeTrip;
      if (trip && Number.isFinite(trip.destLat) && Number.isFinite(trip.destLon)) {
        const remM = haversineMNav(coords.latitude, coords.longitude, trip.destLat, trip.destLon);
        trip.distanceKm = Number((remM / 1000).toFixed(1));
        const spd = Math.max(18, _liveSpeedKmh || 28);
        trip.etaMin = Math.max(1, Math.round((remM / 1000 / spd) * 60));

        if (Array.isArray(trip.routeCoords) && trip.routeCoords.length >= 2 && (Date.now() - _lastRerouteTs > 25000)) {
          let minRouteD = Infinity;
          for (const rc of trip.routeCoords) {
            const d = haversineMNav(coords.latitude, coords.longitude, Number(rc[0]), Number(rc[1]));
            if (d < minRouteD) minRouteD = d;
          }
          if (minRouteD > 140 && window.CaliBrain && window.CaliBrain.computeRouteOsrm) {
            _lastRerouteTs = Date.now();
            const rt = await window.CaliBrain.computeRouteOsrm(coords.latitude, coords.longitude, trip.destLat, trip.destLon, trip.mode).catch(() => null);
            if (rt && rt.ok) {
              trip.routeCoords = rt.coords;
              trip.steps = rt.steps || [];
              trip.distanceKm = rt.distanceKm;
              trip.etaMin = rt.etaMin;
            }
          }
        }
        if (window.CaliLink && window.CaliLink.publishPresence) {
          window.CaliLink.publishPresence().catch(() => {});
        }
      }
      updateNavBannerUi(b);
      if (typeof onTick === "function") onTick();
    }, () => {}, { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 });
  }

  let _fsMapCtrl = null;
  function closeFullScreenMap() {
    stopLiveNavigationWatch();
    const ov = $("overlay-livemap");
    if (ov) ov.classList.add("hidden");
    if (_fsMapCtrl) { try { _fsMapCtrl.destroy(); } catch {} _fsMapCtrl = null; }
  }

  function openFullScreenMap() {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b || !window.CaliLiveMap) return toast("Map unavailable");
    const ov = $("overlay-livemap");
    const cvs = $("fs-map-canvas");
    if (!ov || !cvs) return;
    ov.classList.remove("hidden");
    if (_fsMapCtrl) { try { _fsMapCtrl.destroy(); } catch {} _fsMapCtrl = null; }

    const getMapData = () => {
      const lc = (b.workspace && b.workspace.cali_link) || {};
      const curL = b.profile && b.profile.location;
      const curS = window.CaliLink && window.CaliLink.isPaired() ? window.CaliLink.getPartnerStatusSummary() : null;
      const curP = getPalette();
      return {
        isLight: Boolean(curP.light),
        pri: curP.pri,
        myPos: (curL && Number.isFinite(Number(curL.lat))) ? { lat: Number(curL.lat), lon: Number(curL.lon), label: "Me", heading: _liveHeadingDeg } : null,
        partnerPos: (curS && Number.isFinite(curS.lat)) ? { lat: curS.lat, lon: curS.lon, label: curS.partnerName } : null,
        partnerSos: Boolean(curS && curS.state === "sos"),
        myTrip: lc.activeTrip || null,
        partnerTrip: curS && curS.trip,
        homeGeofence: lc.homeGeofence || "",
        workGeofence: lc.workGeofence || ""
      };
    };

    const drawBottom = () => {
      const lc = (b.workspace && b.workspace.cali_link) || {};
      const curL = b.profile && b.profile.location;
      const curS = window.CaliLink && window.CaliLink.isPaired() ? window.CaliLink.getPartnerStatusSummary() : null;
      const homeZ = window.CaliLiveMap.parseGeofence(lc.homeGeofence);
      const workZ = window.CaliLiveMap.parseGeofence(lc.workGeofence);
      const pill = $("fsmap-status-pill");
      if (pill) {
        pill.textContent = curS && curS.paired
          ? (curS.partnerName + ": " + curS.label + (curS.battery_pct !== null ? (" • " + curS.battery_pct + "%") : ""))
          : ((curL && (curL.full_address || curL.exact_address || curL.label)) || "Live Encrypted Map");
      }
      if ($("fsmap-pt")) $("fsmap-pt").textContent = (curS && curS.partnerName) ? curS.partnerName : "Partner";

      const myT = lc.activeTrip;
      const bot = $("fs-map-bottom");
      if (!bot) return;
      bot.innerHTML = [
        '<div class="flex gap-15">',
        '  <button id="fsm-home-chip" type="button" class="btn btn-sm flex-1 ' + (homeZ ? 'btn-soft' : '') + '">' + (homeZ ? 'Home' : 'Set Home Here') + '</button>',
        '  <button id="fsm-work-chip" type="button" class="btn btn-sm flex-1 ' + (workZ ? 'btn-soft' : '') + '">' + (workZ ? 'Work' : 'Set Work Here') + '</button>',
        (homeZ && !myT ? '  <button id="fsm-nav-home" type="button" class="btn btn-sm btn-primary shrink-0">Go Home</button>' : ''),
        (workZ && !myT ? '  <button id="fsm-nav-work" type="button" class="btn btn-sm btn-primary shrink-0">Go Work</button>' : ''),
        '</div>',
        myT
          ? '<div class="stack" style="gap:6px;"><div class="text-acc" style="font-size:0.74rem;font-weight:600;">Active Trip -> ' + esc(myT.destination) + (myT.etaMin ? (' • ' + myT.etaMin + ' min') : '') + '</div><div class="grid-2"><button id="fsm-ext-nav" type="button" class="btn btn-sm btn-soft">Open in Maps</button><button id="fsm-end-trip" type="button" class="btn btn-sm btn-danger">End Trip</button></div></div>'
          : '<div class="stack" style="gap:6px;"><input id="fsm-dest" class="inp inp-sm" placeholder="Navigate &amp; share destination..." /><div class="grid-2"><button id="fsm-drive" type="button" class="btn btn-sm btn-primary">Drive &amp; Share</button><button id="fsm-commute" type="button" class="btn btn-sm btn-soft">Commute &amp; Share</button></div></div>'
      ].join("");

      if ($("fsm-home-chip")) $("fsm-home-chip").onclick = async () => {
        if (homeZ) { if (_fsMapCtrl) _fsMapCtrl.focus(homeZ.lat, homeZ.lon, 16.5); return; }
        const r = await window.CaliBrain.getNativeLocation(b, true);
        if (r && r.ok && r.location) {
          b.workspace.cali_link.homeGeofence = r.location.lat + "," + r.location.lon + ",220";
          await window.CaliVault.seal();
          if (window.CaliLink && window.CaliLink.syncNativeBackgroundWorker) window.CaliLink.syncNativeBackgroundWorker().catch(() => {});
          toast("Home location saved on map");
          if (_fsMapCtrl) _fsMapCtrl.redraw();
          drawBottom();
        } else toast("Enable GPS to save Home");
      };
      if ($("fsm-work-chip")) $("fsm-work-chip").onclick = async () => {
        if (workZ) { if (_fsMapCtrl) _fsMapCtrl.focus(workZ.lat, workZ.lon, 16.5); return; }
        const r = await window.CaliBrain.getNativeLocation(b, true);
        if (r && r.ok && r.location) {
          b.workspace.cali_link.workGeofence = r.location.lat + "," + r.location.lon + ",220";
          await window.CaliVault.seal();
          if (window.CaliLink && window.CaliLink.syncNativeBackgroundWorker) window.CaliLink.syncNativeBackgroundWorker().catch(() => {});
          toast("Work location saved on map");
          if (_fsMapCtrl) _fsMapCtrl.redraw();
          drawBottom();
        } else toast("Enable GPS to save Work");
      };
      const startCoordsTrip = async (label, zone) => {
        if (!zone) return;
        toast("Routing to " + label + "...");
        try {
          const curLoc = b.profile && b.profile.location;
          let rt = { ok: false, distanceKm: null, etaMin: null, coords: [] };
          if (curLoc && Number.isFinite(Number(curLoc.lat))) {
            rt = await window.CaliBrain.computeRouteOsrm(Number(curLoc.lat), Number(curLoc.lon), zone.lat, zone.lon, "drive");
          }
          await window.CaliLink.startSharedTrip({ destination: label, destLat: zone.lat, destLon: zone.lon, mode: "drive", distanceKm: rt.distanceKm, etaMin: rt.etaMin, routeCoords: rt.coords });
          toast("Shared trip to " + label);
          if (_fsMapCtrl) { if (_fsMapCtrl.setFollow) _fsMapCtrl.setFollow(true); _fsMapCtrl.redraw(); }
          drawBottom();
          updateNavBannerUi(b);
          startLiveNavigationWatch(b, () => { if (_fsMapCtrl) _fsMapCtrl.redraw(); drawBottom(); });
        } catch (err) { toast(err.message); }
      };
      if ($("fsm-nav-home")) $("fsm-nav-home").onclick = () => startCoordsTrip("Home", homeZ);
      if ($("fsm-nav-work")) $("fsm-nav-work").onclick = () => startCoordsTrip("Work", workZ);
      const startDest = async (mode) => {
        const d = ($("fsm-dest") && $("fsm-dest").value || "").trim();
        if (!d) return toast("Enter a destination");
        toast("Plotting route & sharing...");
        try {
          await window.CaliBrain.planAndShareTrip({ destination: d, mode });
          toast("Trip shared!");
          if (_fsMapCtrl) { _fsMapCtrl.redraw(); _fsMapCtrl.fitAll(); }
          drawBottom();
        } catch (err) { toast(err.message); }
      };
      if ($("fsm-drive")) $("fsm-drive").onclick = () => startDest("drive");
      if ($("fsm-commute")) $("fsm-commute").onclick = () => startDest("commute");
      if ($("fsm-end-trip")) $("fsm-end-trip").onclick = async () => { await window.CaliLink.endSharedTrip(true); toast("Trip ended"); if (_fsMapCtrl) _fsMapCtrl.redraw(); drawBottom(); };
      if ($("fsm-ext-nav")) $("fsm-ext-nav").onclick = () => { if (myT && Number.isFinite(myT.destLat)) window.CaliBrain.openUrlNative("https://www.google.com/maps/dir/?api=1&destination=" + myT.destLat + "," + myT.destLon + "&travelmode=" + (myT.mode === "commute" ? "transit" : "driving")); };
    };

    _fsMapCtrl = window.CaliLiveMap.mountInteractive(cvs, () => Object.assign(getMapData(), { onFollowChange(on) { if ($("fsmap-recenter")) $("fsmap-recenter").textContent = on ? "Following" : "Re-Center"; } }));
    setTimeout(() => { if (_fsMapCtrl && _fsMapCtrl.resize) _fsMapCtrl.resize(); }, 80);
    drawBottom();
    updateNavBannerUi(b);
    if (b.workspace && b.workspace.cali_link && b.workspace.cali_link.activeTrip) {
      startLiveNavigationWatch(b, () => { if (_fsMapCtrl) _fsMapCtrl.redraw(); drawBottom(); });
    }

    if ($("btn-fsmap-close")) $("btn-fsmap-close").onclick = closeFullScreenMap;
    if ($("fsmap-zi")) $("fsmap-zi").onclick = () => _fsMapCtrl && _fsMapCtrl.zoomIn();
    if ($("fsmap-zo")) $("fsmap-zo").onclick = () => _fsMapCtrl && _fsMapCtrl.zoomOut();
    if ($("fsmap-both")) $("fsmap-both").onclick = () => _fsMapCtrl && _fsMapCtrl.fitAll();
    if ($("fsmap-me")) $("fsmap-me").onclick = () => { const l = b.profile && b.profile.location; if (l && _fsMapCtrl) _fsMapCtrl.focus(Number(l.lat), Number(l.lon), 16.5); };
    if ($("fsmap-pt")) $("fsmap-pt").onclick = () => { const s = window.CaliLink && window.CaliLink.isPaired() ? window.CaliLink.getPartnerStatusSummary() : null; if (s && Number.isFinite(s.lat) && _fsMapCtrl) _fsMapCtrl.focus(s.lat, s.lon, 16.5); };
    if ($("fsmap-recenter")) $("fsmap-recenter").onclick = () => { if (_fsMapCtrl && _fsMapCtrl.setFollow) { _fsMapCtrl.setFollow(true); $("fsmap-recenter").textContent = "Following"; } };
    if ($("fsmap-voice-nav")) $("fsmap-voice-nav").onclick = () => { _navVoiceEnabled = !_navVoiceEnabled; $("fsmap-voice-nav").classList.toggle("btn-primary", _navVoiceEnabled); toast(_navVoiceEnabled ? "Voice turn guidance on" : "Voice turn guidance off"); };
    if ($("fsmap-3d")) $("fsmap-3d").onclick = () => { const on = _fsMapCtrl && _fsMapCtrl.toggle3D && _fsMapCtrl.toggle3D(); $("fsmap-3d").classList.toggle("btn-primary", Boolean(on)); };
  }

  function openCaliLinkSheet(initialTab) {
    const b = window.CaliVault.getBrain(); if (!b || !window.CaliLink) return;
    let activeTab = initialTab || "overview";
    const checkSvg = '<svg class="ic ic-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
    const boltSvg = '<svg class="ic ic-xs" style="display:inline;vertical-align:-2px;margin-left:3px;" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';

    const draw = () => {
      const cfg = b.workspace.cali_link;
      const paired = window.CaliLink.isPaired();
      const stInfo = paired ? window.CaliLink.getPartnerStatusSummary() : null;
      const shared = (cfg.sharedItems || []).filter((x) => !x.deleted);
      const msgs = (cfg.messages || []).slice(0, 15);

      let contentHtml = "";
      if (!paired) {
        contentHtml = [
          '<div class="card stack">',
          '  <div><div class="s-title">1. Create a New Link (Host)</div><div class="sub-txt">Enter your Relay Server URL and Access Key, then copy the Pair Code for your partner.</div></div>',
          '  <input id="cl-url" class="inp inp-sm" value="' + esc(cfg.supabaseUrl || "") + '" placeholder="Relay Server URL (https://...)" />',
          '  <input id="cl-key" type="text" autocomplete="off" class="inp inp-sm secret-masked" value="' + esc(cfg.supabaseKey || "") + '" placeholder="Relay Access Key" />',
          '  <input id="cl-name" class="inp inp-sm" value="' + esc(cfg.myName || b.profile.userName || "") + '" placeholder="Your display name" />',
          '  <button id="cl-create" type="button" class="btn btn-primary w-full">Create &amp; Copy Pair Code</button>',
          '</div>',
          '<div class="card stack">',
          '  <div><div class="s-title">2. Join With a Pair Code</div><div class="sub-txt">Paste the CALILINK1:... code generated on your partner\'s phone.</div></div>',
          '  <input id="cl-join-name" class="inp inp-sm" value="' + esc(cfg.myName || b.profile.userName || "") + '" placeholder="Your name" />',
          '  <input id="cl-join-code" class="inp inp-sm" placeholder="Paste CALILINK1:... code here" />',
          '  <button id="cl-join-go" type="button" class="btn btn-soft w-full">Join Cali Link</button>',
          '</div>'
        ].join("");
      } else {
        const tabsBar = '<div class="seg-bar grid-4">' +
          [["map", "Map"], ["overview", "Messages"], ["shared", "List (" + shared.filter((x) => !x.done).length + ")"], ["safety", "Safety"]].map(([k, lbl]) =>
            '<button type="button" class="seg-btn ' + (activeTab === k ? "active" : "") + '" data-cl-tab="' + k + '">' + lbl + '</button>'
          ).join("") + '</div>';

        if (activeTab === "map") {
          const _loc = b.profile && b.profile.location;
          const _myT = cfg.activeTrip;
          const _pT = stInfo && stInfo.trip;
          contentHtml = tabsBar + [
            '<div class="card stack" style="gap:8px;">',
            '  <div class="flex items-center justify-between gap-2"><div class="s-title">Live Encrypted Map</div><div class="flex gap-1"><button id="cl-map-me" type="button" class="btn btn-sm" style="min-height:26px;padding:0 8px;">Me</button><button id="cl-map-pt" type="button" class="btn btn-sm" style="min-height:26px;padding:0 8px;">' + esc(stInfo.partnerName) + '</button><button id="cl-map-fit" type="button" class="btn btn-sm btn-soft" style="min-height:26px;padding:0 8px;">Both</button><button id="cl-map-3d" type="button" class="btn btn-sm" style="min-height:26px;padding:0 8px;">3D</button><button id="cl-map-fs" type="button" class="btn btn-sm btn-primary" style="min-height:26px;padding:0 8px;">Full</button></div></div>',
            '  <div class="full-map-box"><canvas id="cl-full-map" style="width:100%;height:100%;display:block;"></canvas><div style="position:absolute;bottom:8px;right:8px;display:flex;flex-direction:column;gap:4px;"><button id="cl-map-zi" type="button" class="btn btn-sm" style="min-height:30px;width:30px;padding:0;">+</button><button id="cl-map-zo" type="button" class="btn btn-sm" style="min-height:30px;width:30px;padding:0;">&minus;</button></div></div>',
            '  <div class="sub-txt" style="font-size:0.72rem;"><strong>You:</strong> ' + esc((_loc && (_loc.full_address || _loc.exact_address || _loc.label)) || "Locating...") + '</div>',
            '  <div class="sub-txt" style="font-size:0.72rem;"><strong>' + esc(stInfo.partnerName) + ':</strong> ' + esc(stInfo.exact_address || stInfo.place || stInfo.label) + (stInfo.battery_pct !== null ? (" • " + stInfo.battery_pct + "%") : "") + '</div>',
            (_myT ? '<div class="card-sm stack" style="gap:6px;"><div class="text-acc" style="font-size:0.72rem;font-weight:600;">Active Trip -> ' + esc(_myT.destination) + '</div><div class="sub-txt" style="font-size:0.72rem;">' + esc(_myT.commuteAdvice || ("Est. " + (_myT.etaMin || "?") + " min")) + '</div><div class="grid-2"><button id="cl-open-ext-nav" type="button" class="btn btn-sm btn-soft">Open in Maps</button><button id="cl-end-trip" type="button" class="btn btn-sm btn-danger">End Trip</button></div></div>' : '<form id="cl-trip-form" class="stack" style="gap:6px;"><input id="cl-trip-dest" class="inp inp-sm" placeholder="Set navigation destination (shared with partner)..." /><div class="grid-2"><button id="cl-trip-drive" type="button" class="btn btn-sm btn-primary">Drive &amp; Share</button><button id="cl-trip-commute" type="button" class="btn btn-sm btn-soft">Commute &amp; Share</button></div></form>'),
            (_pT ? '<div class="card-sm sub-txt" style="font-size:0.74rem;"><strong>' + esc(stInfo.partnerName) + ' is heading to:</strong> ' + esc(_pT.destination) + (_pT.etaMin ? (" (est. " + _pT.etaMin + " min)") : "") + '</div>' : ''),
            '</div>'
          ].join("");
        } else if (activeTab === "shared") {
          contentHtml = tabsBar + [
            '<div class="card stack">',
            '  <div><div class="s-title">Shared Household List</div><div class="sub-txt">Synced privately between both phones. Private Journal stays isolated.</div></div>',
            '  <form id="cl-sh-form" class="flex gap-15"><input id="cl-sh-inp" class="inp inp-sm flex-1" placeholder="Add shared grocery, bill, or errand..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Add</button></form>',
            (shared.length
              ? shared.map((it) => '<div class="row-item"><button type="button" data-sh-tog="' + esc(it.id) + '" class="task-check-btn ' + (it.done ? "done" : "") + '" aria-label="Toggle item">' + (it.done ? checkSvg : "") + '</button><div class="flex-1" style="font-size:0.82rem;' + (it.done ? "text-decoration:line-through;opacity:0.5;" : "") + '"><div>' + esc(it.text) + '</div><div class="text-mut" style="font-size:0.68rem;">' + esc(it.author || "Shared") + '</div></div><button type="button" data-sh-del="' + esc(it.id) + '" class="task-del-btn" aria-label="Delete">&times;</button></div>').join("")
              : '<p class="sub-txt">No shared items yet. Add one above or ask Cali by Voice or Chat.</p>'),
            '</div>'
          ].join("");
        } else if (activeTab === "safety") {
          contentHtml = tabsBar + [
            '<div class="card stack">',
            '  <div class="s-title">Places &amp; Safety Settings</div>',
            '  <div class="grid-2"><button id="cl-set-home" type="button" class="btn btn-sm">Set Home Here</button><button id="cl-set-work" type="button" class="btn btn-sm">Set Work Here</button></div>',
            '  <div class="sub-txt">Home: ' + (cfg.homeGeofence ? "Saved" : "Not set") + ' &bull; Work: ' + (cfg.workGeofence ? "Saved" : "Not set") + ' &bull; Offline alert: ' + (cfg.disconnectThresholdMin || 30) + 'm</div>',
            '  <label class="flex items-center gap-15 sub-txt"><input id="cl-exact-addr" type="checkbox" ' + (cfg.shareExactAddress ? "checked" : "") + ' /><span>Always share complete street address</span></label>',
            '  <label class="flex items-center gap-15 sub-txt"><input id="cl-keep-alive" type="checkbox" ' + (cfg.keepAliveEnabled !== false ? "checked" : "") + ' /><span>Keep Cali Link connected in background (2-gear battery mode)</span></label>',
            (isIos && !isPwa ? '<div class="card-sm stack" style="gap:6px;"><div class="flex items-center justify-between gap-2"><span style="font-size:0.78rem;font-weight:600;">iPhone Background Status</span><span id="cl-ios-bg-stat" class="pill">Checking...</span></div><div class="sub-txt" style="font-size:0.7rem;">Set iPhone Settings -> Cali -> Location to Always for continuous background updates.</div><button id="cl-ios-open-set" type="button" class="btn btn-sm btn-soft w-full">Open iPhone Location Settings</button></div>' : ''),
            '  <button id="cl-safe-clear" type="button" class="btn btn-sm btn-soft w-full">End Active SOS / Send "I\'m Safe"</button>',
            '  <div class="grid-2"><button id="cl-copy-code" type="button" class="btn btn-sm btn-soft">Copy Pair Code</button><button id="cl-revoke" type="button" class="btn btn-sm btn-danger">Revoke Link</button></div>',
            '</div>'
          ].join("");
        } else {
          contentHtml = tabsBar + [
            '<div class="card stack">',
            '  <div class="flex items-center justify-between gap-2"><div><div class="s-title">' + esc(stInfo.partnerName) + '</div><div class="sub-txt">' + esc(stInfo.place || "Paired") + (stInfo.battery_pct !== null ? (" &bull; " + stInfo.battery_pct + "%" + (stInfo.charging ? boltSvg : "")) : "") + '</div></div><span class="pill ' + (stInfo.disconnected ? "pill-warn" : "pill-ok") + '">' + esc(stInfo.label) + '</span></div>',
            (stInfo.exact_address ? '<div class="sub-txt">Address: ' + esc(stInfo.exact_address) + '</div>' : ''),
            (cfg.sosActive ? '<div class="card-sm flex items-center justify-between gap-2" style="border-color:var(--danger);background:rgba(251,113,133,0.18);"><span style="font-size:0.8rem;font-weight:600;color:var(--danger);">Emergency SOS Active</span><button id="cl-end-sos-top" type="button" class="btn btn-sm btn-danger shrink-0">End SOS</button></div>' : '') + (stInfo && stInfo.state === "sos" ? '<div class="card-sm flex items-center justify-between gap-2" style="border-color:var(--danger);"><span style="font-size:0.78rem;font-weight:600;color:var(--danger);">Partner SOS Alert Active</span><button id="cl-clr-partner-sos" type="button" class="btn btn-sm shrink-0">Clear Alert</button></div>' : '') + '  <form id="cl-msg-form" class="flex gap-15"><input id="cl-msg-inp" class="inp inp-sm flex-1" placeholder="Send encrypted note to ' + esc(stInfo.partnerName) + '..." /><button type="submit" class="btn btn-sm btn-primary shrink-0">Send</button></form>',
            '  <div class="grid-3"><button id="cl-sync-now" type="button" class="btn btn-sm btn-soft">Check In</button><button id="cl-pause" type="button" class="btn btn-sm">' + (cfg.paused ? "Resume" : "Pause") + '</button>' + (!cfg.sosActive ? '<button id="cl-sos-btn" type="button" class="btn btn-sm btn-danger">SOS</button>' : '') + '</div>',
            (msgs.length ? '<div class="stack" style="gap:6px;padding-top:6px;border-top:1px solid var(--border-sub);">' + msgs.map((m) => '<div class="row-item"><div class="flex-1"><div style="font-size:0.78rem;font-weight:600;">' + esc(m.from) + '</div><div class="sub-txt">' + esc(m.text) + '</div></div></div>').join("") + '</div>' : '<p class="sub-txt">No messages yet. Send a quick note above.</p>'),
            '</div>'
          ].join("");
        }
      }

      openDetail("Cali Link", paired ? "End-to-End Encrypted" : "Zero-Knowledge Pairing", contentHtml);

      $("detail-body").querySelectorAll("[data-cl-tab]").forEach((btn) => {
        btn.onclick = () => { activeTab = btn.getAttribute("data-cl-tab"); draw(); };
      });
      if ($("cl-create")) $("cl-create").onclick = async () => {
        try {
          const code = await window.CaliLink.configureAndCreatePairCode({ supabaseUrl: $("cl-url").value, supabaseKey: $("cl-key").value, myName: $("cl-name").value });
          await window.CaliBrain.copyToClipboardNative(code);
          toast("Pair Code copied! Paste it into your partner's Cali.");
          draw();
        } catch (e) { toast(e.message); }
      };
      if ($("cl-join-go")) $("cl-join-go").onclick = async () => {
        try {
          const r = await window.CaliLink.joinPairCode($("cl-join-code").value, $("cl-join-name").value);
          toast("Paired with " + r.partnerName + "!");
          draw();
        } catch (e) { toast(e.message); }
      };
      if ($("cl-msg-form")) $("cl-msg-form").onsubmit = async (e) => {
        e.preventDefault(); const v = ($("cl-msg-inp").value || "").trim(); if (!v) return;
        $("cl-msg-inp").value = "";
        try { await window.CaliLink.sendMessage(v); toast("Encrypted note sent"); draw(); } catch (err) { toast(err.message); }
      };
      if ($("cl-sync-now")) $("cl-sync-now").onclick = async () => { toast("Checking in..."); await window.CaliLink.publishPresence().catch(() => {}); await window.CaliLink.pullUpdates().catch(() => {}); draw(); };
      if ($("cl-pause")) $("cl-pause").onclick = async () => { cfg.paused = !cfg.paused; await window.CaliVault.seal(); await window.CaliLink.syncNativeBackgroundWorker(); toast(cfg.paused ? "Presence sharing paused" : "Presence sharing resumed"); draw(); };
      if ($("cl-sos-btn")) $("cl-sos-btn").onclick = async () => { if (cfg.sosActive) { await window.CaliLink.stopEmergencySos(); toast("Emergency SOS stopped — partner notified"); draw(); return; } openConfirmSheet("Send Emergency SOS?", "Immediately share your exact street address, closest landmarks & battery?", "Send SOS", async () => { try { await window.CaliLink.sendEmergencySos(""); toast("Emergency SOS sent!"); draw(); } catch (e) { toast(e.message); } }); };
      if ($("cl-sh-form")) $("cl-sh-form").onsubmit = async (e) => { e.preventDefault(); const v = ($("cl-sh-inp").value || "").trim(); if (!v) return; $("cl-sh-inp").value = ""; await window.CaliLink.updateSharedItem("add", v); draw(); };
      $("detail-body").querySelectorAll("[data-sh-tog]").forEach((el) => el.onclick = async () => { await window.CaliLink.updateSharedItem("toggle", el.getAttribute("data-sh-tog")); draw(); });
      $("detail-body").querySelectorAll("[data-sh-del]").forEach((el) => el.onclick = async () => { await window.CaliLink.updateSharedItem("delete", el.getAttribute("data-sh-del")); draw(); });
      if ($("cl-set-home")) $("cl-set-home").onclick = async () => { const loc = await window.CaliBrain.getNativeLocation(b, true); if (loc && loc.ok && loc.location) { cfg.homeGeofence = loc.location.lat + "," + loc.location.lon + ",220"; await window.CaliVault.seal(); await window.CaliLink.syncNativeBackgroundWorker(); toast("Home spot saved"); draw(); } else toast("Enable GPS to save Home"); };
      if ($("cl-set-work")) $("cl-set-work").onclick = async () => { const loc = await window.CaliBrain.getNativeLocation(b, true); if (loc && loc.ok && loc.location) { cfg.workGeofence = loc.location.lat + "," + loc.location.lon + ",220"; await window.CaliVault.seal(); await window.CaliLink.syncNativeBackgroundWorker(); toast("Work spot saved"); draw(); } else toast("Enable GPS to save Work"); };
      if ($("cl-full-map") && window.CaliLiveMap) {
        if (window.__caliMapCtrl) { try { window.__caliMapCtrl.destroy(); } catch {} }
        window.__caliMapCtrl = window.CaliLiveMap.mountInteractive($("cl-full-map"), () => {
          const curL = b.profile && b.profile.location;
          const curS = window.CaliLink.getPartnerStatusSummary();
          const curP = getPalette();
          return {
            isLight: Boolean(curP.light), pri: curP.pri,
            myPos: (curL && Number.isFinite(Number(curL.lat))) ? { lat: Number(curL.lat), lon: Number(curL.lon), label: "Me" } : null,
            partnerPos: (curS && Number.isFinite(curS.lat)) ? { lat: curS.lat, lon: curS.lon, label: curS.partnerName } : null,
            partnerSos: Boolean(curS && curS.state === "sos"),
            myTrip: b.workspace.cali_link && b.workspace.cali_link.activeTrip,
            partnerTrip: curS && curS.trip,
            homeGeofence: b.workspace.cali_link && b.workspace.cali_link.homeGeofence,
            workGeofence: b.workspace.cali_link && b.workspace.cali_link.workGeofence
          };
        });
        if ($("cl-map-zi")) $("cl-map-zi").onclick = () => window.__caliMapCtrl.zoomIn();
        if ($("cl-map-zo")) $("cl-map-zo").onclick = () => window.__caliMapCtrl.zoomOut();
        if ($("cl-map-fit")) $("cl-map-fit").onclick = () => window.__caliMapCtrl.fitAll();
        if ($("cl-map-fs")) $("cl-map-fs").onclick = () => { closeDetail(); openFullScreenMap(); };
        if ($("cl-map-3d")) $("cl-map-3d").onclick = () => { const on = window.__caliMapCtrl.toggle3D && window.__caliMapCtrl.toggle3D(); $("cl-map-3d").classList.toggle("btn-primary", Boolean(on)); };
        if ($("cl-map-me")) $("cl-map-me").onclick = () => { const l = b.profile && b.profile.location; if (l) window.__caliMapCtrl.focus(Number(l.lat), Number(l.lon), 16); };
        if ($("cl-map-pt")) $("cl-map-pt").onclick = () => { const s = window.CaliLink.getPartnerStatusSummary(); if (s && Number.isFinite(s.lat)) window.__caliMapCtrl.focus(s.lat, s.lon, 16); };
      }
      const startTripUi = async (mode) => {
        const dest = ($("cl-trip-dest") && $("cl-trip-dest").value || "").trim();
        if (!dest) return toast("Enter a destination");
        toast("Plotting route & sharing trip...");
        try { await window.CaliBrain.planAndShareTrip({ destination: dest, mode }); toast("Trip shared!"); draw(); } catch (err) { toast(err.message); }
      };
      if ($("cl-trip-drive")) $("cl-trip-drive").onclick = () => startTripUi("drive");
      if ($("cl-trip-commute")) $("cl-trip-commute").onclick = () => startTripUi("commute");
      if ($("cl-end-trip")) $("cl-end-trip").onclick = async () => { await window.CaliLink.endSharedTrip(true); toast("Trip ended"); draw(); };
      if ($("cl-open-ext-nav")) $("cl-open-ext-nav").onclick = () => { const t = cfg.activeTrip; if (t && Number.isFinite(t.destLat)) { const u = "https://www.google.com/maps/dir/?api=1&destination=" + t.destLat + "," + t.destLon + "&travelmode=" + (t.mode === "commute" ? "transit" : "driving"); window.CaliBrain.openUrlNative(u); } };
      if ($("cl-keep-alive")) $("cl-keep-alive").onchange = async () => { cfg.keepAliveEnabled = $("cl-keep-alive").checked; await window.CaliVault.seal(); await window.CaliLink.syncNativeBackgroundWorker(); toast(cfg.keepAliveEnabled ? "Background link keep-alive enabled" : "Background link keep-alive off"); };
      if ($("cl-exact-addr")) $("cl-exact-addr").onchange = async () => { cfg.shareExactAddress = $("cl-exact-addr").checked; await window.CaliVault.seal(); toast("Updated"); };
      if ($("cl-end-sos-top")) $("cl-end-sos-top").onclick = async () => { await window.CaliLink.stopEmergencySos(); toast("Emergency SOS ended — partner notified"); draw(); render(); };
      if ($("cl-clr-partner-sos")) $("cl-clr-partner-sos").onclick = async () => { await window.CaliLink.clearPartnerSosBanner(); toast("Partner SOS alert cleared"); draw(); render(); };
      if (isIos && !isPwa && capPlugins.CaliNative && capPlugins.CaliNative.getIosLocationStatus) {
        capPlugins.CaliNative.getIosLocationStatus().then((ls) => {
          const el = $("cl-ios-bg-stat");
          if (el && ls) { el.textContent = ls.auth || "Unknown"; el.className = "pill " + (ls.isAlways ? "pill-ok" : "pill-warn"); }
        }).catch(() => {});
      }
      if ($("cl-ios-open-set")) $("cl-ios-open-set").onclick = () => { if (capPlugins.CaliNative && capPlugins.CaliNative.openIosAppSettings) capPlugins.CaliNative.openIosAppSettings(); };
      if ($("cl-safe-clear")) $("cl-safe-clear").onclick = async () => { await window.CaliLink.stopEmergencySos(); toast("Sent I'm Safe — Emergency SOS ended"); draw(); render(); };
      if ($("cl-copy-code")) $("cl-copy-code").onclick = async () => { const bundle = { v: 1, u: cfg.supabaseUrl, k: cfg.supabaseKey, s: cfg.linkSecretB64, n: cfg.myName || "Me" }; const code = "CALILINK1:" + btoa(unescape(encodeURIComponent(JSON.stringify(bundle)))); await window.CaliBrain.copyToClipboardNative(code); toast("Pair Code copied!"); };
      if ($("cl-revoke")) $("cl-revoke").onclick = () => openConfirmSheet("Revoke Cali Link?", "Disconnect and wipe the shared Link Key on this phone?", "Revoke", async () => { await window.CaliLink.revokeLink(); toast("Cali Link revoked"); draw(); });
    };
    window.__caliRedrawLinkSheet = () => { if (st.detailOpen && $("detail-title") && $("detail-title").textContent === "Cali Link") draw(); };
    draw();
  }

  function openVoiceprintSheet() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    let recording = false;
    const draw = () => {
      const vp = b.profile.voiceprints || { enabled: false, owner: null, partner: null };
      const html = [
        '<div class="card stack">',
        '  <div class="flex justify-between items-center"><div><div class="s-title">Voiceprint Protection</div><div class="sub-txt">On-device verification — zero audio sent to cloud</div></div><button id="vp-tog" type="button" class="btn btn-sm ' + (vp.enabled ? 'btn-primary' : '') + '">' + (vp.enabled ? 'On' : 'Off') + '</button></div>',
        '  <div class="sub-txt">Owner: ' + (vp.owner ? ('Enrolled (' + esc(vp.owner.name || 'Owner') + ')') : 'Not enrolled yet') + ' &bull; Partner: ' + (vp.partner ? ('Enrolled (' + esc(vp.partner.name || 'Partner') + ')') : 'Not enrolled') + '</div>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">1. Owner Voiceprint</div>',
        '  <div class="sub-txt">Tap below and speak a natural 2-second sentence (e.g., &quot;Cali, check my schedule for today&quot;).</div>',
        '  <button id="vp-rec-owner" type="button" class="btn btn-primary w-full" ' + (recording ? 'disabled' : '') + '>' + (recording ? 'Listening...' : (vp.owner ? 'Re-Enroll Owner Voice' : 'Enroll Owner Voice')) + '</button>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">2. Introduce Trusted Partner</div>',
        '  <div class="sub-txt">Enables Partner Safe mode: warm chat &amp; shared list, while Private Journal, personal memories &amp; vitals stay strictly hidden.</div>',
        '  <input id="vp-partner-name" class="inp inp-sm" value="' + esc((vp.partner && vp.partner.name) || '') + '" placeholder="Partner display name" />',
        '  <div class="grid-2"><button id="vp-rec-partner" type="button" class="btn btn-soft" ' + (recording ? 'disabled' : '') + '>' + (vp.partner ? 'Re-Enroll Partner' : 'Record Partner') + '</button><button id="vp-rm-partner" type="button" class="btn btn-danger" ' + (!vp.partner ? 'disabled' : '') + '>Remove</button></div>',
        '</div>'
      ].join("");
      openDetail("Voiceprint Access Control", "On-Device Speaker Security", html);

      if ($("vp-tog")) $("vp-tog").onclick = async () => {
        if (!vp.owner && !vp.enabled) return toast("Enroll your Owner voice first");
        vp.enabled = !vp.enabled;
        b.profile.voiceprints = vp;
        await window.CaliVault.seal();
        draw(); render(); toast(vp.enabled ? "Voiceprint protection active" : "Voiceprint protection off");
      };
      if ($("vp-rec-owner")) $("vp-rec-owner").onclick = async () => {
        if (!window.CaliVoiceprint) return;
        recording = true; draw(); toast("Speak naturally for 2.5 seconds...");
        try {
          const s = await window.CaliVoiceprint.recordSample(2600);
          const prevVecs = vp.owner && Array.isArray(vp.owner.samples) ? vp.owner.samples.slice(-2) : [];
          prevVecs.push(s.vector);
          vp.owner = { name: b.profile.userName || "Owner", vector: window.CaliVoiceprint.mergeEmbeddings(prevVecs), samples: prevVecs, enrolledAt: new Date().toISOString() };
          vp.enabled = true;
          b.profile.voiceprints = vp;
          await window.CaliVault.seal();
          toast("Owner voiceprint saved (" + prevVecs.length + " sample" + (prevVecs.length > 1 ? "s" : "") + ")");
        } catch (err) { toast(err.message); }
        finally { recording = false; draw(); render(); }
      };
      if ($("vp-rec-partner")) $("vp-rec-partner").onclick = async () => {
        if (!window.CaliVoiceprint) return;
        const pName = ($("vp-partner-name").value || "").trim() || "Partner";
        recording = true; draw(); toast("Have " + pName + " speak naturally for 2.5 seconds...");
        try {
          const s = await window.CaliVoiceprint.recordSample(2600);
          const prevVecs = vp.partner && Array.isArray(vp.partner.samples) ? vp.partner.samples.slice(-2) : [];
          prevVecs.push(s.vector);
          vp.partner = { name: pName, vector: window.CaliVoiceprint.mergeEmbeddings(prevVecs), samples: prevVecs, enrolledAt: new Date().toISOString() };
          b.profile.voiceprints = vp;
          await window.CaliVault.seal();
          toast(pName + " enrolled in Partner Safe mode");
        } catch (err) { toast(err.message); }
        finally { recording = false; draw(); render(); }
      };
      if ($("vp-rm-partner")) $("vp-rm-partner").onclick = () => {
        openConfirmSheet("Remove partner voiceprint?", "Remove stored trusted partner voice profile?", "Remove", async () => {
          vp.partner = null;
          b.profile.voiceprints = vp;
          await window.CaliVault.seal();
          toast("Partner voiceprint removed"); draw(); render();
        });
      };
    };
    draw();
  }

  function openDictionarySheet() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const draw = () => {
      const list = Array.isArray(b.profile.dictionary) ? b.profile.dictionary : [];
      const html = [
        '<div class="card stack">',
        '  <div><div class="s-title">Add Name, Place or Taglish Term</div><div class="sub-txt">Stops voice mishearings and invented Tagalog words. Stored strictly inside your encrypted vault.</div></div>',
        '  <input id="dc-term" class="inp inp-sm" placeholder="Exact spelling (name, street, slang, acronym)" />',
        '  <input id="dc-snd" class="inp inp-sm" placeholder="Common mishearings or pronunciation (comma-separated)" />',
        '  <input id="dc-note" class="inp inp-sm" placeholder="Optional context (e.g. family, local place, work term)" />',
        '  <button id="dc-add" type="button" class="btn btn-primary w-full">Save to Dictionary</button>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">Saved Terms (' + list.length + ')</div>',
        list.length ? list.map((d) => '<div class="row-item"><div class="flex-1" style="min-width:0;"><div style="font-size:0.84rem;font-weight:600;" class="truncate">' + esc(d.term) + '</div><div class="sub-txt truncate" style="font-size:0.7rem;">' + esc([d.soundsLike ? ("Fix: " + d.soundsLike) : "", d.note || ""].filter(Boolean).join(" • ") || "Exact spelling anchored") + '</div></div><button type="button" data-dc-del="' + esc(d.id) + '" class="btn btn-sm btn-danger shrink-0">Remove</button></div>').join("") : '<p class="sub-txt">No dictionary entries yet. Add family names, local places, or phrases Cali mishears.</p>',
        '</div>'
      ].join("");
      openDetail("Personal Dictionary", "Voice & Taglish Grounding", html);
      if ($("dc-add")) $("dc-add").onclick = async () => {
        const term = ($("dc-term").value || "").trim();
        if (!term) return toast("Enter a word or name");
        await window.CaliBrain.addDictionaryTerm({ term, soundsLike: $("dc-snd").value, note: $("dc-note").value });
        toast("Saved to Dictionary"); draw(); render();
      };
      $("detail-body").querySelectorAll("[data-dc-del]").forEach((el) => {
        el.onclick = () => {
          const id = el.getAttribute("data-dc-del");
          openConfirmSheet("Remove dictionary term?", "Remove this term from your personal dictionary?", "Remove", async () => {
            b.profile.dictionary = (b.profile.dictionary || []).filter((x) => x.id !== id);
            await window.CaliVault.seal();
            toast("Removed"); draw(); render();
          });
        };
      });
    };
    draw();
  }

  function openAutomationsSheet() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    let pickInterval = 60;
    const intervals = [
      { value: "15", label: "Every 15 minutes" },
      { value: "30", label: "Every 30 minutes" },
      { value: "60", label: "Every 1 hour" },
      { value: "120", label: "Every 2 hours" },
      { value: "360", label: "Every 6 hours" },
      { value: "1440", label: "Once daily" }
    ];
    const draw = () => {
      const list = Array.isArray(b.workspace.automations) ? b.workspace.automations : [];
      const curLbl = (intervals.find((x) => Number(x.value) === pickInterval) || intervals[2]).label;
      const html = [
        '<div class="card stack">',
        '  <div><div class="s-title">New Recurring Tracker</div><div class="sub-txt">Runs automatically in background on Android and via Shortcuts (cali://run-automation) on iPhone.</div></div>',
        '  <input id="au-name" class="inp inp-sm" placeholder="Tracker name (e.g. Local Safety Sweep)" />',
        '  <input id="au-query" class="inp inp-sm" placeholder="What to search or check (use {partner_area} for partner location)" />',
        '  <button id="au-pick-int" type="button" class="select-btn"><span>' + esc(curLbl) + '</span><span>&#9662;</span></button>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="au-partner" type="checkbox" /><span>Include paired partner area (decrypted locally in RAM)</span></label>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="au-wx" type="checkbox" checked /><span>Include live weather &amp; hazard alerts</span></label>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="au-hl" type="checkbox" /><span>Include wearable health vitals</span></label>',
        '  <button id="au-add" type="button" class="btn btn-primary w-full">Save Tracker</button>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">Saved Trackers (' + list.length + ')</div>',
        list.length ? list.map((a) => {
          const hist = Array.isArray(a.runHistory) ? a.runHistory.slice(0, 3) : [];
          return '<div class="card-sm stack" style="gap:7px;">' +
            '<div class="flex items-center justify-between gap-2"><div class="flex-1" style="min-width:0;"><div style="font-size:0.84rem;font-weight:600;" class="truncate">' + esc(a.name) + '</div><div class="sub-txt" style="font-size:0.7rem;">Every ' + (a.intervalMinutes >= 60 ? (Math.round(a.intervalMinutes / 60) + 'h') : (a.intervalMinutes + 'm')) + (a.lastRunAt ? (' &bull; Last: ' + new Date(a.lastRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : ' &bull; Waiting for first run') + '</div></div><button type="button" data-au-tog="' + esc(a.id) + '" class="btn btn-sm ' + (a.enabled ? 'btn-primary' : '') + '">' + (a.enabled ? 'On' : 'Off') + '</button></div>' +
            (a.lastSummary ? '<div class="sub-txt" style="font-size:0.76rem;">' + esc(a.lastSummary) + '</div>' : '') +
            (hist.length > 1 ? '<div class="sub-txt" style="font-size:0.68rem;opacity:0.75;">Log entries: ' + hist.length + '</div>' : '') +
            '<div class="flex gap-15"><button type="button" data-au-run="' + esc(a.id) + '" class="btn btn-sm btn-soft flex-1">Run Now</button><button type="button" data-au-del="' + esc(a.id) + '" class="btn btn-sm btn-danger">Delete</button></div>' +
          '</div>';
        }).join("") : '<p class="sub-txt">No recurring trackers yet. Create one above or ask Cali in Chat.</p>',
        '</div>'
      ].join("");
      openDetail("Automations & Trackers", "Real Scheduled Background Reports", html);
      if ($("au-pick-int")) $("au-pick-int").onclick = () => openCodedPicker("Check Interval", intervals, String(pickInterval), (v) => { pickInterval = parseInt(v, 10) || 60; draw(); });
      if ($("au-add")) $("au-add").onclick = async () => {
        const nm = ($("au-name").value || "").trim(), qr = ($("au-query").value || "").trim();
        if (!nm && !qr) return toast("Enter a tracker name or query");
        await window.CaliBrain.addAutomation({ name: nm || qr.slice(0, 48), query: qr || nm, intervalMinutes: pickInterval, usePartner: Boolean($("au-partner").checked), useWeather: Boolean($("au-wx").checked), useHealth: Boolean($("au-hl").checked) });
        toast("Tracker saved & scheduled");
        draw(); render();
      };
      $("detail-body").querySelectorAll("[data-au-tog]").forEach((el) => {
        el.onclick = async () => {
          const hit = (b.workspace.automations || []).find((x) => x.id === el.getAttribute("data-au-tog"));
          if (hit) { hit.enabled = !hit.enabled; await window.CaliVault.seal(); await window.CaliBrain.syncAutomationsToNative(); draw(); render(); }
        };
      });
      $("detail-body").querySelectorAll("[data-au-run]").forEach((el) => {
        el.onclick = async () => {
          toast("Running live tracker...");
          try { await window.CaliBrain.runAutomationNow(el.getAttribute("data-au-run"), { manual: true }); toast("Report updated"); draw(); render(); }
          catch (err) { toast(err.message); }
        };
      });
      $("detail-body").querySelectorAll("[data-au-del]").forEach((el) => {
        el.onclick = () => {
          const id = el.getAttribute("data-au-del");
          openConfirmSheet("Delete tracker?", "Stop and remove this recurring automation?", "Delete", async () => {
            b.workspace.automations = (b.workspace.automations || []).filter((x) => x.id !== id);
            await window.CaliVault.seal();
            await window.CaliBrain.syncAutomationsToNative();
            toast("Tracker deleted"); draw(); render();
          });
        };
      });
    };
    draw();
  }

  function openPulseScannerSheet() {
    if (!window.CaliPulseScanner) return toast("Pulse scanner unavailable");
    const pal = getPalette();
    const html = [
      '<div class="card stack">',
      '  <div><div class="s-title">In-App Optical Pulse Scanner</div><div class="sub-txt">Gently cover your rear camera lens and flash with your fingertip for 12 seconds. Works on Android &amp; iPhone.</div></div>',
      '  <div class="ppg-wave-box"><canvas id="ppg-wave-cvs" style="width:100%;height:100%;display:block;"></canvas></div>',
      '  <div class="flex items-center justify-between"><span id="ppg-stat" class="sub-txt">Ready to scan</span><strong id="ppg-bpm" style="font-size:1.15rem;">-- bpm</strong></div>',
      '  <div class="grid-2"><button id="ppg-go" type="button" class="btn btn-primary">Start 12s Scan</button><button id="ppg-stop" type="button" class="btn btn-soft">Stop</button></div>',
      '  <div id="ppg-advice" class="sub-txt" style="font-size:0.78rem;"></div>',
      '</div>'
    ].join("");
    openDetail("Live Pulse Scan", "Optical Camera Photoplethysmography", html);

    if ($("ppg-stop")) $("ppg-stop").onclick = () => { window.CaliPulseScanner.stop(); if ($("ppg-stat")) $("ppg-stat").textContent = "Scan stopped"; };
    if ($("ppg-go")) $("ppg-go").onclick = async () => {
      if ($("ppg-stat")) $("ppg-stat").textContent = "Place fingertip over rear camera + flash...";
      try {
        await window.CaliPulseScanner.start({
          canvas: $("ppg-wave-cvs"),
          strokeColor: pal.hi || "#CBD5E1",
          durationMs: 12000,
          onProgress(info) {
            if ($("ppg-stat")) $("ppg-stat").textContent = info.fingerOk ? ("Measuring... " + Math.round(info.progress * 100) + "%") : "Cover rear camera lens & flash gently";
            if (info.liveBpm && $("ppg-bpm")) $("ppg-bpm").textContent = info.liveBpm + " bpm";
          },
          async onComplete(res) {
            if (!res || res.error || !res.bpm) {
              if ($("ppg-stat")) $("ppg-stat").textContent = (res && res.error) || "Could not read pulse. Try again gently.";
              return;
            }
            if ($("ppg-bpm")) $("ppg-bpm").textContent = res.bpm + " bpm" + (res.hrv ? (" • HRV " + res.hrv + "ms") : "");
            if ($("ppg-stat")) $("ppg-stat").textContent = "Saved privately to encrypted vault";
            await window.CaliBrain.ingestHealthTelemetry({ hr: res.bpm, hrv: res.hrv || undefined, source: "camera_ppg" });
            const alertObj = window.CaliBrain.getActiveHealthAlert ? window.CaliBrain.getActiveHealthAlert() : null;
            if ($("ppg-advice")) {
              $("ppg-advice").textContent = alertObj ? (alertObj.title + ": " + alertObj.advice) : "Pulse looks within a steady range for your current baseline.";
            }
            toast("Pulse saved: " + res.bpm + " bpm");
            render();
          }
        });
      } catch (err) {
        if ($("ppg-stat")) $("ppg-stat").textContent = err.message || "Camera permission required";
      }
    };
  }

  function openHealthSheet() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const draw = () => {
      const ht = b.workspace.health_telemetry || { latest: null, history: [], shareInSos: true, showHomeVitals: true };
      const l = ht.latest;
      const shortcutUrl = "cali://health?hr=[HeartRate]&rhr=[RestingHR]&spo2=[SpO2]&steps=[Steps]&sleep_min=[SleepMin]&kcal=[ActiveEnergy]";
      const html = [
        '<div class="card stack">',
        '  <div class="flex items-center justify-between gap-2"><div class="s-title">Latest Biometrics</div><button id="hl-scan-ppg" type="button" class="btn btn-sm btn-primary shrink-0">Scan Pulse (Camera)</button></div>',
        l ? [
          '  <div class="grid-2">',
          '    <div class="card-sm"><div class="sub-txt">Heart Rate</div><div style="font-size:1.1rem;font-weight:600;">' + (l.hr !== null ? (l.hr + ' bpm') : '--') + '</div></div>',
          '    <div class="card-sm"><div class="sub-txt">Blood Oxygen</div><div style="font-size:1.1rem;font-weight:600;">' + (l.spo2 !== null ? (l.spo2 + '%') : '--') + '</div></div>',
          '    <div class="card-sm"><div class="sub-txt">Sleep</div><div style="font-size:1.1rem;font-weight:600;">' + (l.sleepMin !== null ? ((l.sleepMin / 60).toFixed(1) + ' h') : '--') + '</div></div>',
          '    <div class="card-sm"><div class="sub-txt">Steps</div><div style="font-size:1.1rem;font-weight:600;">' + (l.steps !== null ? Math.round(l.steps) : '--') + '</div></div>',
          '  </div>',
          '  <div class="sub-txt">Resting HR: ' + (l.rhr !== null ? (l.rhr + ' bpm') : '--') + ' &bull; HRV: ' + (l.hrv !== null ? (l.hrv + ' ms') : '--') + ' &bull; Updated ' + (l.updatedAt ? new Date(l.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '') + '</div>'
        ].join("") : '<p class="sub-txt">No watch biometrics synced yet. Connect your Smart Band via Shortcuts below or log a snapshot.</p>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="hl-sos" type="checkbox" ' + (ht.shareInSos !== false ? 'checked' : '') + ' /><span>Include Heart Rate &amp; SpO2 during Emergency SOS</span></label>',
        '  <label class="flex items-center gap-15 sub-txt"><input id="hl-home" type="checkbox" ' + (ht.showHomeVitals !== false ? 'checked' : '') + ' /><span>Show compact Vitals card on Home</span></label>',
        '</div>',
        '<div class="card stack">',
        '  <div><div class="s-title">iPhone Smart Band Auto-Sync Bridge</div><div class="sub-txt">Sync Smart Band -> Health App -> Apple Shortcuts Automation opening this deep link every hour:</div></div>',
        '  <div class="card-sm" style="font-size:0.72rem;word-break:break-all;font-family:monospace;">' + esc(shortcutUrl) + '</div>',
        '  <button id="hl-copy-sc" type="button" class="btn btn-sm btn-soft w-full">Copy Shortcuts Deep-Link Template</button>',
        '</div>',
        '<div class="card stack">',
        '  <div class="s-title">Quick Manual Log</div>',
        '  <div class="grid-2"><input id="hl-hr" type="number" class="inp inp-sm" placeholder="Heart Rate (bpm)" /><input id="hl-spo2" type="number" class="inp inp-sm" placeholder="SpO2 (%)" /></div>',
        '  <div class="grid-2"><input id="hl-steps" type="number" class="inp inp-sm" placeholder="Steps" /><input id="hl-sleep" type="number" step="0.1" class="inp inp-sm" placeholder="Sleep (hours)" /></div>',
        '  <button id="hl-save" type="button" class="btn btn-primary w-full">Save Vitals Privately</button>',
        '</div>'
      ].join("");
      openDetail("Smartwatch Health", "Zero-Knowledge Encrypted Biometrics", html);
      if ($("hl-scan-ppg")) $("hl-scan-ppg").onclick = openPulseScannerSheet;
      if ($("hl-sos")) $("hl-sos").onchange = async () => { ht.shareInSos = $("hl-sos").checked; b.workspace.health_telemetry = ht; await window.CaliVault.seal(); toast("Updated"); };
      if ($("hl-home")) $("hl-home").onchange = async () => { ht.showHomeVitals = $("hl-home").checked; b.workspace.health_telemetry = ht; await window.CaliVault.seal(); render(); };
      if ($("hl-copy-sc")) $("hl-copy-sc").onclick = async () => { await window.CaliBrain.copyToClipboardNative(shortcutUrl); toast("Copied Shortcuts template"); };
      if ($("hl-save")) $("hl-save").onclick = async () => {
        await window.CaliBrain.ingestHealthTelemetry({
          hr: $("hl-hr").value || undefined,
          spo2: $("hl-spo2").value || undefined,
          steps: $("hl-steps").value || undefined,
          sleepHours: $("hl-sleep").value || undefined,
          source: "manual"
        });
        toast("Vitals saved privately"); draw(); render();
      };
    };
    draw();
  }

  function openTapoSetupSheet() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const lanCams = (st.lanDevices || []).filter((d) => d && (d.deviceType === "camera" || (d.openPorts || []).includes(2020) || (d.openPorts || []).includes(554)));
    const firstIp = lanCams[0] ? lanCams[0].ip : "";
    const html = [
      '<div class="card stack">',
      '  <div><div class="s-title">Connect TP-Link Tapo C200</div><div class="sub-txt">1. In Tapo app -> Camera Settings -> Advanced -> Camera Account, create a local username &amp; password. 2. Enter IP &amp; credentials below (sealed in your encrypted vault).</div></div>',
      (lanCams.length ? '<div class="sub-txt">Detected camera on Wi-Fi: <strong>' + esc(firstIp) + '</strong></div>' : '<button id="tp-scan-lan" type="button" class="btn btn-sm btn-soft w-full">Scan Wi-Fi for Camera IP</button>'),
      '  <input id="tp-name" class="inp inp-sm" value="Tapo C200" placeholder="Camera name (e.g. Living Room)" />',
      '  <input id="tp-ip" class="inp inp-sm" value="' + esc(firstIp) + '" placeholder="Camera IP (e.g. 192.168.1.50)" />',
      '  <input id="tp-user" class="inp inp-sm" placeholder="Tapo Camera Account Username" />',
      '  <input id="tp-pass" type="password" class="inp inp-sm" placeholder="Tapo Camera Account Password" />',
      '  <button id="tp-save" type="button" class="btn btn-primary w-full">Save &amp; Open Live View</button>',
      '</div>'
    ].join("");
    openDetail("Add Home Camera", "Direct Local Wi-Fi (Zero PC Required)", html);

    if ($("tp-scan-lan")) $("tp-scan-lan").onclick = async () => {
      toast("Scanning Wi-Fi for Tapo camera...");
      const r = await window.CaliBrain.getWifiAndLanInfo(true).catch(() => null);
      if (r && Array.isArray(r.devices)) {
        st.lanDevices = r.devices;
        const found = r.devices.find((d) => d.deviceType === "camera" || (d.openPorts || []).includes(2020) || (d.openPorts || []).includes(554));
        if (found && $("tp-ip")) { $("tp-ip").value = found.ip; toast("Found camera at " + found.ip); }
        else toast("Scan complete — enter IP from Tapo Device Info if needed");
      }
    };
    if ($("tp-save")) $("tp-save").onclick = async () => {
      try {
        const cam = await window.CaliBrain.saveHomeCamera({
          name: $("tp-name").value,
          ip: $("tp-ip").value,
          user: $("tp-user").value,
          pass: $("tp-pass").value
        });
        toast("Camera saved");
        openCameraViewerSheet(cam.id);
      } catch (err) { toast(err.message); }
    };
  }

  function openCameraViewerSheet(camId) {
    const b = window.CaliVault.getBrain(); if (!b) return;
    const cams = (b.workspace && b.workspace.cameras) || [];
    if (!cams.length) return openTapoSetupSheet();
    const cam = cams.find((c) => c.id === camId) || cams[0];
    let liveTimer = null;
    let closed = false;

    const html = [
      '<div class="card stack">',
      '  <div class="flex items-center justify-between gap-2"><div class="s-title">' + esc(cam.name) + ' <span class="sub-txt">(' + esc(cam.ip) + ')</span></div><button id="cv-add-cam" type="button" class="btn btn-sm">+ Add</button></div>',
      '  <div class="cam-preview-box"><img id="cv-cam-img" alt="Camera feed" style="width:100%;height:100%;object-fit:cover;display:none;" /><span id="cv-cam-stat" class="sub-txt">Connecting to camera...</span></div>',
      '  <div class="grid-3"><button id="cv-snap-now" type="button" class="btn btn-sm btn-soft">Refresh</button><button id="cv-vision-ask" type="button" class="btn btn-sm btn-primary">Ask Cali Vision</button><button id="cv-del-cam" type="button" class="btn btn-sm btn-danger">Remove</button></div>',
      '  <div id="cv-vision-out" class="sub-txt" style="font-size:0.78rem;"></div>',
      '</div>',
      '<div class="card stack">',
      '  <div class="s-title">Pan &amp; Tilt Control</div>',
      '  <div class="grid-3"><span></span><button type="button" data-ptz="up" class="btn btn-sm">Tilt Up</button><span></span><button type="button" data-ptz="left" class="btn btn-sm">Pan Left</button><button type="button" data-ptz="center" class="btn btn-sm btn-soft">Snap</button><button type="button" data-ptz="right" class="btn btn-sm">Pan Right</button><span></span><button type="button" data-ptz="down" class="btn btn-sm">Tilt Down</button><span></span></div>',
      '</div>'
    ].join("");
    openDetail("Home Camera", "Direct Local ONVIF / RTSP", html);

    const grabFrame = async () => {
      if (closed || !st.detailOpen) { clearInterval(liveTimer); return; }
      const r = await window.CaliBrain.captureHomeCameraFrame(cam.id).catch(() => null);
      if (closed || !st.detailOpen) return;
      if (r && r.ok && r.dataUrl) {
        const img = $("cv-cam-img");
        const stEl = $("cv-cam-stat");
        if (img) { img.src = r.dataUrl; img.style.display = "block"; }
        if (stEl) stEl.style.display = "none";
      } else {
        const stEl = $("cv-cam-stat");
        if (stEl) stEl.textContent = (r && r.error) || "Waiting for camera on Wi-Fi...";
      }
    };

    grabFrame();
    liveTimer = setInterval(grabFrame, 2800);

    if ($("cv-add-cam")) $("cv-add-cam").onclick = () => { closed = true; clearInterval(liveTimer); openTapoSetupSheet(); };
    if ($("cv-snap-now")) $("cv-snap-now").onclick = grabFrame;
    if ($("cv-vision-ask")) $("cv-vision-ask").onclick = async () => {
      if ($("cv-vision-out")) $("cv-vision-out").textContent = "Analyzing camera view...";
      const v = await window.CaliBrain.analyzeHomeCameraWithVision("Describe what is visible in the room right now.", cam.id);
      if ($("cv-vision-out")) $("cv-vision-out").textContent = v && v.ok ? v.description : ((v && v.error) || "Analysis failed");
    };
    $("detail-body").querySelectorAll("[data-ptz]").forEach((btn) => {
      btn.onclick = async () => {
        const d = btn.getAttribute("data-ptz");
        if (d === "center") return grabFrame();
        await window.CaliBrain.moveHomeCameraPtz(d, cam.id);
        setTimeout(grabFrame, 450);
      };
    });
    if ($("cv-del-cam")) $("cv-del-cam").onclick = () => {
      openConfirmSheet("Remove camera?", "Remove " + cam.name + " from saved cameras?", "Remove", async () => {
        closed = true; clearInterval(liveTimer);
        b.workspace.cameras = (b.workspace.cameras || []).filter((x) => x.id !== cam.id);
        await window.CaliVault.seal();
        closeDetail(); render(); toast("Camera removed");
      });
    };
  }

  function openLanDetail(ip) {
    const b = window.CaliVault.getBrain(), saved = (b.workspace.lanDevices || []).find((x) => x.ip === ip), live = st.lanDevices.find((x) => x.ip === ip);
    const d = Object.assign({ ip, name: ip, port: 80, service: "device", mac: "", controls: [] }, live || {}, saved || {});
    const draw = () => {
      openDetail(d.name || d.ip, d.ip, '<div class="card stack"><div class="grid-2">' + (() => { const dt = String(d.deviceType || "device"); const btns = ['<button id="ld-probe" type="button" class="btn btn-primary">Check Status</button>']; if (["web","router","home_assistant","wled","printer","local_ai"].includes(dt) || (d.openPorts || []).includes(80) || (d.openPorts || []).includes(443)) btns.push('<button id="ld-admin" type="button" class="btn">Open Web UI</button>'); if (dt === "tv" || (d.openPorts || []).includes(8008)) btns.push('<button id="ld-cast" type="button" class="btn">Inspect TV / Cast</button>'); if (dt === "pc" || d.mac) btns.push('<button id="ld-wol" type="button" class="btn">Wake Computer</button>'); if (dt === "local_ai" || (d.openPorts || []).includes(11434)) btns.push('<button id="ld-use-ai" type="button" class="btn btn-soft">Use as Offline AI</button>'); return btns.join(""); })() + '</div><div id="ld-out" class="sub-txt"></div></div><div class="card stack"><div class="s-title">Save Name &amp; Wake Address</div><input id="ld-name" class="inp inp-sm" value="' + esc(d.name) + '" placeholder="Device nickname" /><input id="ld-mac" class="inp inp-sm" value="' + esc(d.mac || "") + '" placeholder="MAC address (AA:BB:CC:DD:EE:FF)" /><button id="ld-save" type="button" class="btn btn-sm btn-primary">Save</button></div><div class="card stack"><div class="s-title">Quick Buttons</div>' + (d.controls || []).map((c, i) => '<div class="row-item"><span class="truncate" style="font-size:12px;">' + esc(c.label) + '</span><div class="flex gap-1"><button type="button" class="btn btn-sm btn-primary" data-lc-r="' + i + '">Run</button><button type="button" class="btn btn-sm btn-danger" data-lc-d="' + i + '">&times;</button></div></div>').join("") + '<input id="lc-lbl" class="inp inp-sm" placeholder="Button name" /><div class="grid-2"><select id="lc-meth" class="inp inp-sm"><option value="POST">POST</option><option value="GET">GET</option></select><input id="lc-url" class="inp inp-sm" value="http://' + esc(d.ip) + '" /></div><button id="lc-add" type="button" class="btn btn-sm">+ Add Button</button></div>');
      $("ld-probe").addEventListener("click", async () => { $("ld-out").textContent = "Checking..."; const r = await window.CaliBrain.probeLanDevice(d.ip); $("ld-out").textContent = r.ok ? (r.reachable ? "Online (" + r.latencyMs + "ms)" : "Offline") : (r.error || "Unavailable"); });
      if ($("ld-use-ai")) $("ld-use-ai").addEventListener("click", async () => { b.keys.localLlm = Object.assign(b.keys.localLlm || {}, { enabled: true, baseUrl: "http://" + d.ip + ":11434/v1" }); await window.CaliVault.seal(); toast("Set " + d.ip + " as Offline Home AI"); });
      if ($("ld-admin")) $("ld-admin").addEventListener("click", () => window.CaliBrain.openUrlNative("http://" + d.ip));
      if ($("ld-cast")) $("ld-cast").addEventListener("click", async () => { const r = await window.CaliBrain.inspectCastDevice(d.ip); $("ld-out").textContent = r.ok ? ("TV: " + r.name) : "Not a Cast TV"; });
      if ($("ld-wol")) $("ld-wol").addEventListener("click", async () => { const mac = $("ld-mac").value.trim() || d.mac; if (!mac) return toast("Add MAC address first"); const r = await window.CaliBrain.wakeLanDevice(mac); $("ld-out").textContent = r.ok ? "Wake signal sent" : r.error; });
      $("ld-save").addEventListener("click", async () => { d.name = $("ld-name").value.trim() || d.ip; d.mac = $("ld-mac").value.trim(); await window.CaliBrain.saveLanDeviceProfile(d); toast("Saved"); draw(); });
      $("lc-add").addEventListener("click", async () => { const lbl = $("lc-lbl").value.trim(), url = $("lc-url").value.trim(); if (!lbl || !url) return; d.controls = d.controls || []; d.controls.push({ label: lbl, method: $("lc-meth").value, url, body: "" }); await window.CaliBrain.saveLanDeviceProfile(d); draw(); });
      $("detail-body").querySelectorAll("[data-lc-r]").forEach((x) => x.addEventListener("click", async () => { const r = await window.CaliBrain.executeLanHttpControl(d.controls[parseInt(x.getAttribute("data-lc-r"), 10)]); $("ld-out").textContent = r.ok ? "Done" : (r.error || "Failed"); }));
      $("detail-body").querySelectorAll("[data-lc-d]").forEach((x) => x.addEventListener("click", async () => { d.controls.splice(parseInt(x.getAttribute("data-lc-d"), 10), 1); await window.CaliBrain.saveLanDeviceProfile(d); draw(); }));
    };
    draw();
  }

  function openVaultDiffDetail(env) {
    openDetail("Compare Backup", "Preview before restoring", '<div class="card stack"><input id="vd-pass" type="password" class="inp" placeholder="Backup passcode..." /><button id="vd-go" type="button" class="btn btn-primary">Preview</button><div id="vd-out" class="stack"></div></div>');
    $("vd-go").addEventListener("click", async () => {
      try {
        const p = $("vd-pass").value, r = await window.CaliVault.peekVaultDiff(p, env);
        $("vd-out").innerHTML = '<div class="card-sm stack">' + r.summaryLines.map((l) => '<div style="font-size:12px;">' + esc(l) + '</div>').join("") + '</div><button id="vd-apply" type="button" class="btn btn-primary">Restore This Backup</button>';
        $("vd-apply").addEventListener("click", async () => { await window.CaliVault.unlock(p, env); toast("Backup restored"); closeDetail(); });
      } catch (e) { toast(e.message); }
    });
  }

  function openRotatePassDetail() {
    openDetail("Change Passcode", "Re-locks your private backup", '<div class="card stack"><input id="rp1" type="password" class="inp" placeholder="New passcode (4+ chars)" /><input id="rp2" type="password" class="inp" placeholder="Confirm new passcode" /><button id="rp-go" type="button" class="btn btn-primary">Save New Passcode</button></div>');
    $("rp-go").addEventListener("click", async () => {
      const a = $("rp1").value.trim(), b = $("rp2").value.trim(); if (a.length < 4 || a !== b) return toast("Passcodes must match");
      await window.CaliVault.rotatePassphrase(a); toast("Passcode updated"); closeDetail();
    });
  }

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
      let sqSum = 0; for (let i = 0; i < samples; i++) { const v = dv.getInt16(i * 2, true) / 32768; ch[i] = v; if (i % 8 === 0) sqSum += v * v; } const chunkRms = Math.sqrt(sqSum / Math.max(1, samples / 8));
      const src = playCtx.createBufferSource(); src.buffer = buf; src.connect(playCtx.destination);
      const at = Math.max(playCtx.currentTime, nextPlay); src.start(at); nextPlay = at + buf.duration; caliSpeakQueue.push({ start: at, end: at + buf.duration, rms: Math.max(0.14, chunkRms) });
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
    caliSpeakQueue = [];
    st.caliSpeakLevel = 0;
    const b = window.CaliVault.getBrain(); if (!b) return toast("Unlock Cali first");
    const cands = await window.CaliBrain.getVoiceCandidates(b);
    if (!cands || !cands.length) throw new Error("No Voice model available.");
    if (!forSight) $("voice-status").textContent = "Connecting..."; else $("sight-out").textContent = "Connecting Live Guide...";
    await window.CaliBrain.setVoiceForegroundActive(true, forSight ? "Cali Camera Guide" : "Cali Live Voice");

    const lang = (b.profile && b.profile.languagePref) || "English";
    const styleNotes = (b.self_model && b.self_model.style_notes) || "Warm & concise";
    const langRule = window.CaliBrain.getLanguageGuidance ? window.CaliBrain.getLanguageGuidance(b) : ("Always speak in " + lang + ".");
    const _voiceRs = window.CaliBrain.buildUnifiedContext ? window.CaliBrain.buildUnifiedContext(b, "", { includeRecentChat: true }) : { xml: "" };
    const _honestyRule = (window.CaliBrain && window.CaliBrain.EPISTEMIC_HONESTY_RULES) || "";
    const _whisperRule = st.voiceWhispering ? "\n<whisper_mode>The user is whispering in a quiet space. Reply briefly, softly, and calmly.</whisper_mode>" : "";
    const peekCtxBlock = (st.lastPeekContext && (Date.now() - st.lastPeekContext.at < 300000)) ? ("\n<recent_screen_peek>The user just shared/peeked their screen. Your summary was: " + st.lastPeekContext.summary + " | Screen text: " + st.lastPeekContext.text + ". Continue discussing it conversationally.</recent_screen_peek>") : "";
    const sys = forSight
      ? window.CaliBrain.getSightSystemInstruction(b, st.sightMode)
      : ("<role>You are Cali, a warm, capable personal AI companion for " + (b.profile.userName || "the user") + ". Style: " + styleNotes + ".</role>\n<voice_delivery>- " + langRule + "\n- Speak naturally in 1 to 3 crisp conversational sentences unless asked for detail.\n- Never speak Markdown symbols, asterisks, bullet points, JSON, or raw URLs aloud.</voice_delivery>\n<capabilities_rule>You have FULL tool access: call build_project_or_game for HTML games/apps/pages, create_artifact for documents/files, start_deep_research for multi-source research, open_camera_guide whenever the user asks to open or use the camera or look at something physically in front of them (never refuse explicit camera requests), log_journal_entry when the user shares personal feelings or diary-worthy moments, plus your calendar, contacts, call/SMS, smart-home, routines, page alerts, night mode, memory, alarm, media, and web tools. Never claim you lack these abilities.</capabilities_rule>" + (_honestyRule ? ("\n" + _honestyRule) : "") + (_voiceRs.xml ? ("\n" + _voiceRs.xml + "\nYou MUST strictly follow all rules in <mandatory_user_rules>, <owner_coding_dna>, and <active_skills>.") : "") + _whisperRule + peekCtxBlock);

    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const AC = window.AudioContext || window.webkitAudioContext;
      micCtx = new AC();
      if (micCtx.state === "suspended") await micCtx.resume().catch(() => {});
      if (!playCtx) playCtx = new AC({ sampleRate: 24000 });
      if (playCtx.state === "suspended") await playCtx.resume().catch(() => {});
      const srcNode = micCtx.createMediaStreamSource(micStream);
      micSink = micCtx.createGain(); micSink.gain.value = 0;
      const sendPcmBuf = (buf) => {
        if (!voiceReady || !liveWs || liveWs.readyState !== 1) return;
        if (!forSight && !st.voiceMicOn) return;
        const bytes = new Uint8Array(buf); let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        liveWs.send(JSON.stringify({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: btoa(bin) } } }));
      };
      let usedWorklet = false;
      if (micCtx.audioWorklet && typeof AudioWorkletNode === "function") {
        try {
          await micCtx.audioWorklet.addModule("./pcm-worklet.js");
          micProc = new AudioWorkletNode(micCtx, "cali-pcm-processor");
          micProc.port.onmessage = (ev) => { if (ev.data) sendPcmBuf(ev.data); };
          srcNode.connect(micProc); micProc.connect(micSink); micSink.connect(micCtx.destination);
          usedWorklet = true;
        } catch {}
      }
      if (!usedWorklet) {
        micProc = micCtx.createScriptProcessor(4096, 1, 1);
        micProc.onaudioprocess = (ev) => {
          if (!voiceReady || !liveWs || liveWs.readyState !== 1) return;
          if (!forSight && !st.voiceMicOn) return;
          liveWs.send(JSON.stringify({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: to16kB64(ev.inputBuffer.getChannelData(0), micCtx.sampleRate) } } }));
        };
        srcNode.connect(micProc); micProc.connect(micSink); micSink.connect(micCtx.destination);
      }
    } catch (e) {
      throw new Error("Microphone access needed");
    }

    let idx = 0;
    const tryNext = () => new Promise((resolve, reject) => {
      if (idx >= cands.length) { reject(new Error("Voice connection timed out. Tap mic to retry.")); return; }
      const c = cands[idx++];
      voiceReady = false;
      const ws = new WebSocket("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" + encodeURIComponent(c.key));
      liveWs = ws;
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { try { ws.close(); } catch {} } }, 6500);

      ws.onopen = () => {
        const setupObj = {
          model: "models/" + c.model,
          generationConfig: { responseModalities: st.stealth ? ["TEXT"] : ["AUDIO"] },
          contextWindowCompression: { slidingWindow: {} },
          systemInstruction: { parts: [{ text: sys }] },
          tools: window.CaliBrain.LIVE_VOICE_TOOLS
        };
        if (resumeHandle) setupObj.sessionResumption = { handle: resumeHandle };
        ws.send(JSON.stringify({ setup: setupObj }));
      };
      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data instanceof Blob ? await ev.data.text() : String(ev.data));
          if (msg.sessionResumptionUpdate && msg.sessionResumptionUpdate.newHandle) resumeHandle = msg.sessionResumptionUpdate.newHandle;
          if (msg.goAway && (st.voiceOpen || st.sightLiveOn)) {
            try { ws.close(); } catch {}
            setTimeout(() => { if (st.voiceOpen || st.sightLiveOn) startLiveSession(forSight).catch(() => {}); }, 250);
            return;
          }
          if (msg.setupComplete !== undefined) {
            clearTimeout(timer); settled = true; voiceReady = true;
            if (forSight) { $("sight-out").textContent = "Live Guide active. Point camera and speak."; startSightFrameLoop(); }
            else { st.voiceMicOn = true; $("voice-status").textContent = "Listening"; }
            resolve(); return;
          }
          const calls = msg.toolCall && msg.toolCall.functionCalls;
          if (Array.isArray(calls)) {
            const resp = [];
            for (const fc of calls) {
              const out = await window.CaliBrain.executeVoiceTool(fc.name, fc.args || {});
              if (out.label) toast(out.label);
              resp.push({ id: fc.id, name: fc.name, response: out.result });
            }
            if (ws.readyState === 1) ws.send(JSON.stringify({ toolResponse: { functionResponses: resp } }));
          }
          for (const part of (msg.serverContent?.modelTurn?.parts || [])) {
            if (part.inlineData?.data) playPcm24k(part.inlineData.data);
            if (part.text) { if (forSight) $("sight-out").textContent = window.CaliBrain && window.CaliBrain.stripAllEmojis ? window.CaliBrain.stripAllEmojis(part.text) : part.text; else if (st.voiceOpen) { const cleanT = window.CaliBrain && window.CaliBrain.applyDictionaryCorrections ? window.CaliBrain.applyDictionaryCorrections(window.CaliVault.getBrain(), part.text) : String(part.text).trim(); if (cleanT) st.voiceLog.push(cleanT); } }
          }
        } catch {}
      };
      ws.onclose = () => {
        clearTimeout(timer);
        voiceReady = false;
        if (!settled) { resumeHandle = ""; tryNext().then(resolve).catch(reject); }
      };
    });
    await tryNext();
  }

  function unlockVoiceAudioSync() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!playCtx) playCtx = new AC({ sampleRate: 24000 });
      if (playCtx.state === "suspended") playCtx.resume().catch(() => {});
    } catch {}
  }

  let _wakeRec = null;
  function stopWakeWordListener() {
    st.wakeActive = false;
    try { if (_wakeRec) { _wakeRec.onend = null; _wakeRec.stop(); } } catch {}
    _wakeRec = null;
  }

  function syncWakeWordListener(b) {
    stopWakeWordListener();
    const enabled = Boolean(b && b.profile && b.profile.prefs && b.profile.prefs.wakeWordEnabled);
    if (!enabled || st.voiceOpen || st.guestMode) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      rec.onresult = (ev) => {
        if (st.voiceOpen) return;
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = String(ev.results[i][0].transcript || "").toLowerCase();
          if (/\b(hey|hi|ok|okay)\s+cali\b/.test(t)) {
            stopWakeWordListener();
            openVoiceHud();
            return;
          }
        }
      };
      rec.onend = () => {
        if (st.wakeActive && !st.voiceOpen && !document.hidden) {
          setTimeout(() => { try { rec.start(); } catch {} }, 600);
        }
      };
      rec.onerror = () => {};
      _wakeRec = rec;
      st.wakeActive = true;
      rec.start();
    } catch {}
  }

  async function toggleGuestMode() {
    if (!st.guestMode) {
      openConfirmSheet("Enable Guest Mode?", "Hides Private Journal, Memory Core, Cali Link, Health Vitals & Settings until you exit.", "Enter Guest Mode", async () => {
        st.guestMode = true;
        if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("guest");
        stopWakeWordListener();
        st.pillar = "home";
        render();
        toast("Guest Mode active — private vault hidden");
      });
    } else {
      st.guestMode = false;
      if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("owner");
      const b = window.CaliVault.getBrain();
      if (b) syncWakeWordListener(b);
      render();
      toast("Exited Guest Mode");
    }
  }

  async function runVoiceprintGate() {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b || st.guestMode) {
      if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode(st.guestMode ? "guest" : "owner");
      st.voiceSpeakerRole = st.guestMode ? "guest" : "owner";
      return { allowed: true, role: st.voiceSpeakerRole };
    }
    const vp = b.profile && b.profile.voiceprints;
    if (!vp || !vp.enabled || !vp.owner || !Array.isArray(vp.owner.vector) || !window.CaliVoiceprint) {
      if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("owner");
      st.voiceSpeakerRole = "owner";
      return { allowed: true, role: "owner" };
    }
    const statusEl = $("voice-status");
    const ovBtn = $("btn-voice-bio-override");
    if (ovBtn) ovBtn.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Verifying voiceprint...";
    try {
      const sample = await window.CaliVoiceprint.recordSample(1700, (lvl) => {
        st.targetEnergy = Math.min(0.95, 0.16 + lvl * 8);
      });
      st.voiceWhispering = Boolean(b.profile.prefs && b.profile.prefs.whisperMode !== false && window.CaliVoiceprint.detectWhisper(sample.rms));
      const res = window.CaliVoiceprint.verifySpeaker(
        null, 16000, null
      );
      const ownerScore = window.CaliVoiceprint.cosineSimilarity(sample.vector, vp.owner.vector);
      const partnerScore = (vp.partner && Array.isArray(vp.partner.vector))
        ? window.CaliVoiceprint.cosineSimilarity(sample.vector, vp.partner.vector) : 0;
      const oTh = Number(vp.ownerThreshold) || 0.80;
      const pTh = Number(vp.partnerThreshold) || 0.78;

      if (ownerScore >= oTh && ownerScore >= partnerScore - 0.02) {
        st.voiceSpeakerRole = "owner";
        if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("owner");
        if (ovBtn) ovBtn.classList.add("hidden");
        return { allowed: true, role: "owner", whisper: st.voiceWhispering };
      }
      if (partnerScore >= pTh) {
        st.voiceSpeakerRole = "partner_safe";
        if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("partner_safe");
        if (statusEl) statusEl.textContent = "Partner Safe Mode (" + ((vp.partner && vp.partner.name) || "Partner") + ")";
        return { allowed: true, role: "partner_safe", whisper: st.voiceWhispering };
      }
      st.voiceSpeakerRole = "stranger";
      const ownerNm = (vp.owner && vp.owner.name) || (b.profile && b.profile.userName) || "my owner";
      const refusal = "I am sorry, I can only speak and follow commands from " + ownerNm + ".";
      if (statusEl) statusEl.textContent = refusal;
      try {
        if (window.speechSynthesis) {
          const u = new SpeechSynthesisUtterance(refusal);
          u.rate = 0.98;
          window.speechSynthesis.speak(u);
        }
      } catch {}
      toast("Unrecognized voice blocked (0 tokens)");
      return { allowed: false, role: "stranger" };
    } catch {
      st.voiceSpeakerRole = "owner";
      if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("owner");
      return { allowed: true, role: "owner" };
    }
  }

  function openVoiceHud() {
    unlockVoiceAudioSync();
    resumeHandle = "";
    caliSpeakQueue = [];
    st.caliSpeakLevel = 0;
    st.voiceOpen = true; st.voiceMicOn = true;
    $("overlay-voice").classList.remove("hidden");
    startLiveSession(false).catch((e) => { $("voice-status").textContent = "Tap mic to retry"; toast(e.message); });
  }
  function closeVoiceHud() { const _wasOverlayHost = st.voiceOverlayHost; if (st.voiceOverlayHost) { st.voiceOverlayHost = false; window.__CALI_VOICE_OVERLAY_HOST = false; document.documentElement.classList.remove("voice-overlay-host"); document.body.classList.remove("voice-overlay-host"); if ($("btn-voice-full-app")) $("btn-voice-full-app").classList.add("hidden"); } const log = (st.voiceLog || []).filter(Boolean).join(" ").trim(); st.voiceLog = []; st.voiceOpen = false; st.voiceMicOn = false; stopAudioStreams(); $("overlay-voice").classList.add("hidden"); if (_wasOverlayHost && !isIos && capPlugins.CaliNative && capPlugins.CaliNative.closeVoiceOverlay) { capPlugins.CaliNative.closeVoiceOverlay().catch(() => {}); } else if (_wasOverlayHost) { render(); } if (log && window.CaliVault && window.CaliVault.isUnlocked()) { window.CaliVault.appendChatMessage({ role: "cali", text: "Voice Session Summary:\n" + log.slice(0, 900), ctxNote: "Voice Transcript" }).catch(() => {}); } const _bW = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null; if (_bW) syncWakeWordListener(_bW); }

  function captureSightFrame(maxDim, q) {
    const v = $("sight-video"), c = $("sight-canvas"); if (!v || !v.videoWidth) return null;
    let w = v.videoWidth, h = v.videoHeight; if (w > maxDim || h > maxDim) { const r = Math.min(maxDim / w, maxDim / h); w = Math.round(w * r); h = Math.round(h * r); }
    c.width = w; c.height = h; c.getContext("2d").drawImage(v, 0, 0, w, h);
    const dc = $("sight-diff-canvas"), dctx = dc.getContext("2d", { willReadFrequently: true }); dctx.drawImage(v, 0, 0, 32, 32);
    const rgbaArr = dctx.getImageData(0, 0, 32, 32).data, gray = new Uint8Array(1024);
    for (let i = 0, j = 0; i < rgbaArr.length; i += 4, j++) gray[j] = (rgbaArr[i] * 3 + rgbaArr[i + 1] * 6 + rgbaArr[i + 2]) / 10;
    return { dataUrl: c.toDataURL("image/jpeg", q || 0.72), gray };
  }
  function startSightFrameLoop() {
    clearTimeout(sightTimer);
    const tick = () => {
      if (!st.sightOpen || !st.sightLiveOn) return;
      let delay = 1100; const f = captureSightFrame(640, 0.68);
      if (f && voiceReady && liveWs && liveWs.readyState === 1) {
        const diff = window.CaliBrain.computeGrayDiff(sightPrevGray, f.gray); sightPrevGray = f.gray;
        delay = diff >= 7.5 ? 1050 : 3800;
        $("sight-fps").textContent = "Live Guide Active";
        liveWs.send(JSON.stringify({ realtimeInput: { video: { mimeType: "image/jpeg", data: f.dataUrl.split(",")[1] } } }));
      }
      sightTimer = setTimeout(tick, delay);
    };
    sightTimer = setTimeout(tick, 120);
  }
  async function openSight(mode) {
    st.sightMode = mode === "confirm" ? "confirm" : "guide"; st.sightOpen = true; st.sightLiveOn = false; sightPrevGray = null;
    $("overlay-sight").classList.remove("hidden");
    try {
      sightStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const vEl = $("sight-video"); vEl.muted = true; vEl.playsInline = true; vEl.srcObject = sightStream; vEl.onloadedmetadata = () => { vEl.play().catch(() => {}); }; await vEl.play().catch(() => {}); sightTrack = sightStream.getVideoTracks()[0] || null;
    } catch (e) { $("sight-out").textContent = "Allow Camera access to use Camera Guide."; }
  }
  function closeSight() {
    st.sightOpen = false; st.sightLiveOn = false; stopAudioStreams();
    if (sightTrack && st.sightTorch) { try { sightTrack.applyConstraints({ advanced: [{ torch: false }] }); } catch {} }
    if (isIos && st.sightTorch && capPlugins.CaliAndroidData && capPlugins.CaliAndroidData.setTorch) { capPlugins.CaliAndroidData.setTorch({ enabled: false }).catch(() => {}); }
    if (sightStream) { sightStream.getTracks().forEach((t) => t.stop()); sightStream = null; }
    sightTrack = null; st.sightTorch = false; $("overlay-sight").classList.add("hidden");
  }

  async function onVaultUnlocked() {
    const b = window.CaliVault.getBrain(); if (!b) return;
    st.visualStyle = (b.profile.prefs && b.profile.prefs.visualStyle) || "ferrofluid";
    st.voiceOverlayStyle = (b.profile.prefs && b.profile.prefs.voiceOverlayStyle) || "living";
    st.widgetStyle = (b.profile.prefs && b.profile.prefs.widgetStyle) || "unified";
    st.colorMode = (b.profile.prefs && b.profile.prefs.colorMode) || "dark";
    st.paletteId = (b.profile.prefs && b.profile.prefs.paletteId) || "stenn";
    st.cvTwoPass = b.profile.models.coderTwoPass !== false;

    try {
      if (b.self_model && b.self_model.last_greeting) st.greeting = b.self_model.last_greeting;
    } catch {}
    const _isOvBoot = false;
    if (_isOvBoot) {
      st.voiceOverlayHost = true;
      document.documentElement.classList.add("voice-overlay-host");
      document.body.classList.add("voice-overlay-host");
    } else {
      render();
    }

    const initPal = getPalette();
    if (capPlugins.CaliNative && capPlugins.CaliNative.setAppThemeColors) {
      capPlugins.CaliNative.setAppThemeColors({ paletteId: initPal.id, pri: initPal.pri, hi: initPal.hi, ink: initPal.ink, elev: initPal.elev, switchLauncherIcon: false }).catch(() => {});
    }

    if (!b.profile.models.chatPrimary && b.keys.K0) {
      window.CaliBrain.fetchAvailableModels(b, { freeOnly: true, autoSelect: true }).catch(() => {});
    }
    window.CaliBrain.generateDynamicGreeting(b).then((greet) => {
      if (greet && greet !== st.greeting) { if (b.self_model) b.self_model.last_greeting = greet;
        st.greeting = greet;

        const el = document.querySelector(".home-voice-text");
        if (el) el.textContent = greet;
        window.CaliBrain.syncHomeWidget(b, { greeting: greet });
      }
    }).catch(() => {});

    Promise.all([
      window.CaliBrain.getNativeTelemetry().catch(() => null),
      window.CaliBrain.getOverlayStatus().catch(() => st.ov),
      window.CaliVault.getBiometricStatus().catch(() => ({ available: false, enrolled: false }))
    ]).then(([tel, ov, bio]) => {
      st.telemetry = tel; st.ov = ov;
      st.bioAvail = Boolean(bio.available); st.bioEnrolled = Boolean(bio.enrolled);
      if (ov && ov.isVoiceOverlay) { window.__CALI_VOICE_OVERLAY_HOST = true; st.pendingAction = "voice_overlay"; }
      applyPopupHost(Boolean(ov.isPopup || st.pendingPopup));
      if (st.pendingAction) { const a = st.pendingAction, p = st.pendingPopup; st.pendingAction = null; st.pendingPopup = false; executeLaunchAction(a, p); }
      else if (st.popupMode) openChat();
    });

    window.CaliBrain.fetchWeatherAndCalamity(b.profile.location || {}).then((wx) => {
      if (wx && wx.weather) {
        st.weather = wx.weather; st.calamity = wx.calamity;

        const wxBtn = $("btn-wx-refresh");
        if (wxBtn) { const sp = wxBtn.querySelector("span"); if (sp) sp.textContent = ((b.profile && b.profile.location && (b.profile.location.full_address || b.profile.location.exact_address)) || wx.weather.location) + " • " + wx.weather.temp + "°C " + wx.weather.status; }
      }
    }).catch(() => {});
    window.CaliBrain.getNativeLocation(b, false).then((locRes) => {
      if (locRes && locRes.ok) {
        window.CaliBrain.fetchWeatherAndCalamity(b.profile.location || {}).then((wx) => {
          if (wx && wx.weather) {
            st.weather = wx.weather; st.calamity = wx.calamity;

            const wxBtn = $("btn-wx-refresh");
            if (wxBtn) { const sp = wxBtn.querySelector("span"); if (sp) sp.textContent = wx.weather.location + " • " + wx.weather.temp + "°C " + wx.weather.status; }
          }
        }).catch(() => {});
      }
    }).catch(() => {});

    if (isIos && capPlugins.CaliNative && capPlugins.CaliNative.getSideloadRefreshStatus) {
      capPlugins.CaliNative.getSideloadRefreshStatus().then((r) => { st.iosRefresh = r; }).catch(() => {});
    }
    window.CaliBrain.resumePendingResearch();
    if (window.CaliBrain.requestNotificationPermission) window.CaliBrain.requestNotificationPermission().catch(() => {});
    if (!isPwa && !isIos && b.profile.prefs && b.profile.prefs.lockDeckEnabled !== false && capPlugins.CaliNative && capPlugins.CaliNative.setLockScreenControlCard) { capPlugins.CaliNative.setLockScreenControlCard({ enabled: true, title: st.greeting || "Cali Standing By", sub: "Tap for Voice, Chat or Link" }).catch(() => {}); }

    if (!isPwa && window.CaliBrain.getCalendarEvents) {
      window.CaliBrain.getCalendarEvents(7, false).then((r) => {
        if (r && r.ok && Array.isArray(r.events)) {
          st.calEvents = r.events;

          if (st.pillar === "home" && st.homeTab === "calendar") updateHomeOrganizerPartial();
        }
      }).catch(() => {});
    }
    window.CaliBrain.pullBackgroundWatcherResults().then((c) => { if (c > 0) toast(c + " tracked page(s) updated"); });
    window.CaliBrain.consumeAgencyMemoryUpdates();
    if (window.CaliBrain.syncFlowsToBackground) window.CaliBrain.syncFlowsToBackground();
  }

  async function executeLaunchAction(action, isPopup) {
    if (!action || !window.CaliVault.isUnlocked()) return;
    await window.CaliVault.syncFromDiskIfNewer();
    st.ov = await window.CaliBrain.getOverlayStatus();
    applyPopupHost(Boolean(isPopup || st.ov.isPopup || action === "popup_chat" || action === "screen_peek"));
    if (action === "screen_peek") { const ran = syncNativeSafeArea();
    await handlePendingScreenPeek(); if (!ran) openChat(); }
    else if (action === "popup_chat" || action === "chat") { openChat(); setTimeout(() => { if ($("chat-input")) $("chat-input").focus(); }, 80); }
    else if (action === "voice_overlay") { applyPopupHost(false); openVoiceHud(); }
    else if (action === "voice") { applyPopupHost(false); openVoiceHud(); }
    else if (action === "cali_link") { applyPopupHost(false); openCaliLinkSheet("overview"); }
    else if (action === "sos_trigger") { applyPopupHost(false); openConfirmSheet("Confirm Emergency SOS", "Send your exact street address, closest landmarks & battery via Cali Link?", "Send SOS", async () => { try { await window.CaliLink.sendEmergencySos(""); toast("Emergency SOS sent!"); } catch (e) { toast(e.message); } }); }
    else if (action === "sight") { applyPopupHost(false); openSight("guide"); }
    else if (action === "research" || action === "resume_research") { applyPopupHost(false); st.pillar = "create"; st.createTab = "research"; window.CaliBrain.resumePendingResearch(); render(); }
    else if (action === "watchers") { applyPopupHost(false); st.pillar = "settings"; st.setTab = "routines"; render(); }
    else if (typeof action === "string" && action.startsWith("nfc:")) { const r = await window.CaliBrain.evaluateCaliFlows("nfc_tag", action.slice(4)); toast(r.length ? ("Ran: " + r[0].flow) : "Tag scanned"); }
  }

  function lockNow() {
    closeSight(); closeVoiceHud(); closeCanvas(); closeDetail(); st.chatOpen = false; $("overlay-chat").classList.add("hidden");
    window.CaliVault.lock(); st.authMode = "unlock"; render();
  }

  window.addEventListener("pointerup", () => { st.ptr.active = false; st.targetEnergy = 0.16; });
  document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", () => { st.pillar = btn.getAttribute("data-pillar"); render(); }));
  $("btn-privacy").addEventListener("click", () => { st.privacy = st.privacy === "private" ? "shared" : "private"; toast(st.privacy === "private" ? "Private Mode" : "Shared Room Mode"); render(); });
  $("btn-stealth").addEventListener("click", () => setGlobalStealth(!st.stealth));
  $("qr-camera").addEventListener("click", () => openSight("guide"));
  $("qr-screen").addEventListener("click", () => window.CaliBrain.triggerScreenPeekNative());
  $("qr-orb").addEventListener("click", async () => {
    st.ov = await window.CaliBrain.getOverlayStatus();
    if (!st.ov.overlayGranted) { toast("Allow Display Over Other Apps first"); await window.CaliBrain.requestOverlayPermission(); return; }
    const next = !st.ov.orbRunning; await window.CaliBrain.setFloatingOrbRunning(next); st.ov = await window.CaliBrain.getOverlayStatus();
    toast(next ? "Floating Bubble Active" : "Floating Bubble Stopped"); render();
  });
  $("qr-hud").addEventListener("click", async () => {
    if (st.hudWakeLock) { try { await st.hudWakeLock.release(); } catch {} st.hudWakeLock = null; toast("Screen Stay-On Off"); }
    else if (navigator.wakeLock) { try { st.hudWakeLock = await navigator.wakeLock.request("screen"); toast("Screen will stay awake"); } catch { toast("Unavailable"); } }
    if (typeof window.__caliRedrawLinkSheet === "function") window.__caliRedrawLinkSheet();
    if (st.pillar === "home" && typeof window.__caliUpdateHomeLinkPartial === "function") window.__caliUpdateHomeLinkPartial();
    else if (st.pillar !== "memory") render();
  });

  let holdT = null, held = false;
  $("btn-ask-cali").addEventListener("pointerdown", () => { held = false; holdT = setTimeout(() => { held = true; window.CaliBrain.hapticTap("single"); openVoiceHud(); }, 400); });
  $("btn-ask-cali").addEventListener("pointerup", () => { clearTimeout(holdT); if (!held) openChat(); });
  $("btn-ask-cali").addEventListener("pointerleave", () => clearTimeout(holdT));

  $("btn-chat-back").addEventListener("click", closeChat);
  $("btn-chat-expand").addEventListener("click", async () => { await window.CaliVault.seal({ immediateDiskSync: true }); await window.CaliBrain.expandPopupToFullApp("chat"); });
  if ($("btn-chat-new")) $("btn-chat-new").addEventListener("click", async () => { await window.CaliVault.createChatThread("New Chat"); st.chatChips = []; renderChatFeed(); toast("New chat started"); });
  $("btn-chat-history").addEventListener("click", () => { st.historyOpen = true; $("overlay-history").classList.remove("hidden"); renderHistory(); });
  $("btn-hist-back").addEventListener("click", () => { st.historyOpen = false; $("overlay-history").classList.add("hidden"); });
  $("btn-hist-new").addEventListener("click", async () => { await window.CaliVault.createChatThread("New Chat"); st.historyOpen = false; $("overlay-history").classList.add("hidden"); renderChatFeed(); });
  $("btn-chat-voice").addEventListener("click", openVoiceHud);
  if ($("btn-chat-cancel")) $("btn-chat-cancel").addEventListener("click", () => window.CaliBrain.cancelActiveTurn());
  $("chat-img-input").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = async () => { st.attachImg = await window.CaliBrain.compressImageDataUrl(r.result); st.attachName = f.name; renderChatFeed(); }; r.readAsDataURL(f); e.target.value = ""; });
  $("chat-form").addEventListener("submit", (e) => { e.preventDefault(); if (st.chatLoading) { window.CaliBrain.cancelActiveTurn(); return; } const v = $("chat-input").value; $("chat-input").value = ""; sendChat(v); });

  $("btn-voice-close").addEventListener("click", closeVoiceHud);
  if ($("btn-voice-bio-override")) $("btn-voice-bio-override").addEventListener("click", async () => {
    try {
      const ok = window.CaliVault.unlockWithBiometrics ? await window.CaliVault.unlockWithBiometrics().then(() => true).catch(() => false) : true;
      if (ok || !st.bioEnrolled) {
        st.voiceSpeakerRole = "owner";
        if (window.CaliBrain.setAccessMode) window.CaliBrain.setAccessMode("owner");
        $("btn-voice-bio-override").classList.add("hidden");
        toast("Owner verified");
        startLiveSession(false);
      }
    } catch { toast("Verification canceled"); }
  });
  $("btn-voice-mic").addEventListener("click", () => { st.voiceMicOn = !st.voiceMicOn; $("voice-status").textContent = st.voiceMicOn ? "Listening" : "Muted"; });

  $("btn-sight-close").addEventListener("click", closeSight);
  $("btn-sight-guide").addEventListener("click", () => { st.sightMode = "guide"; $("btn-sight-guide").classList.add("btn-primary"); $("btn-sight-confirm").classList.remove("btn-primary"); });
  $("btn-sight-confirm").addEventListener("click", () => { st.sightMode = "confirm"; $("btn-sight-confirm").classList.add("btn-primary"); $("btn-sight-guide").classList.remove("btn-primary"); });
  $("btn-sight-torch").addEventListener("click", async () => {
    st.sightTorch = !st.sightTorch;
    if (isIos && capPlugins.CaliAndroidData && capPlugins.CaliAndroidData.setTorch) {
      await capPlugins.CaliAndroidData.setTorch({ enabled: st.sightTorch }); toast(st.sightTorch ? "Light On" : "Light Off"); return;
    }
    if (!sightTrack) return;
    try { await sightTrack.applyConstraints({ advanced: [{ torch: st.sightTorch }] }); toast(st.sightTorch ? "Light On" : "Light Off"); } catch { st.sightTorch = false; toast("Light unsupported"); }
  });
  $("btn-sight-snap").addEventListener("click", async () => { const f = captureSightFrame(960, 0.8); if (!f) return toast("Camera starting..."); $("sight-out").textContent = "Checking photo..."; try { const r = await window.CaliBrain.analyzeSightSnapshot(f.dataUrl, st.sightMode, $("sight-q").value); $("sight-out").textContent = r.summary; } catch (e) { $("sight-out").textContent = e.message; } });
  $("sight-ask-form").addEventListener("submit", (e) => { e.preventDefault(); $("btn-sight-snap").click(); });
  $("btn-sight-live").addEventListener("click", () => { st.sightLiveOn = !st.sightLiveOn; $("btn-sight-live").textContent = st.sightLiveOn ? "Stop Guide" : "Live Guide"; if (st.sightLiveOn) startLiveSession(true).catch((e) => toast(e.message)); else stopAudioStreams(); });

  $("btn-cv-close").addEventListener("click", closeCanvas);
  document.querySelectorAll("[data-cv-mode]").forEach((x) => x.addEventListener("click", () => { st.cvMode = x.getAttribute("data-cv-mode"); renderCanvasStage(); }));
  $("btn-cv-save").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a && $("cv-ed")) { await window.CaliBrain.createOrUpdateArtifact(b, { id: a.id, title: a.title, format: a.format, content: $("cv-ed").value }); st.cvMode = "preview"; renderCanvasStage(); toast("Saved"); } });
  if ($("btn-cv-copy")) $("btn-cv-copy").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.copyToClipboardNative(a.content || ""); toast("Copied"); } });
  if ($("btn-cv-stenn")) $("btn-cv-stenn").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.copyToClipboardNative(window.CaliBrain.formatStennSnippet(a)); toast("Copied snippet"); } });
  if ($("btn-cv-export")) $("btn-cv-export").addEventListener("click", async () => { const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId); if (a) { await window.CaliBrain.exportArtifactToDevice(a); toast("Saved"); } });
  if ($("btn-cv-chat")) $("btn-cv-chat").addEventListener("click", async () => {
    const b = window.CaliVault.getBrain();
    const art = b && (b.workspace.artifacts || []).find((x) => x.id === st.cvArtId);
    if (art) {
      if (window.CaliBrain.setActiveCanvasArtifact) window.CaliBrain.setActiveCanvasArtifact(art.id);
      const existingTh = art.chatThreadId && (b.workspace.chats || []).find((c) => c.id === art.chatThreadId);
      if (existingTh) {
        await window.CaliVault.selectChatThread(existingTh.id);
      } else {
        const nt = await window.CaliVault.createChatThread("Project: " + art.title);
        if (nt) {
          art.chatThreadId = nt.id;
          await window.CaliVault.appendChatMessage({ role: "cali", text: "I have **" + art.title + "** (" + String(art.format || "html").toUpperCase() + ") open right here. What would you like me to change, add, or review?", artifactId: art.id });
        }
      }
    }
    closeCanvas(); openChat();
    setTimeout(() => { if ($("chat-input")) $("chat-input").focus(); }, 80);
  });
  if ($("btn-cv-voice")) $("btn-cv-voice").addEventListener("click", () => { if (window.CaliBrain.setActiveCanvasArtifact) window.CaliBrain.setActiveCanvasArtifact(st.cvArtId); closeCanvas(); openVoiceHud(); });
  if ($("cv-copilot-form")) $("cv-copilot-form").addEventListener("submit", async (e) => {
    e.preventDefault(); const q = ($("cv-copilot-input").value || "").trim(); if (!q || !st.cvArtId) return;
    $("cv-copilot-input").value = ""; $("btn-cv-send").textContent = "..."; toast("Updating...");
    try { const r = await window.CaliBrain.editArtifactWithCali(st.cvArtId, q, { skillSlug: st.cvSkill, twoPass: st.cvTwoPass }); st.cvMode = "preview"; renderCanvasStage(); toast(r.reply || "Updated"); } catch (err) { toast(err.message); } finally { $("btn-cv-send").textContent = "Update"; }
  });
  $("btn-detail-back").addEventListener("click", closeDetail);

  window.CaliBrain.setThinkingListener((msg) => { if (!st.chatLoading) return; st.thinkingLabel = msg || "Thinking..."; const el = $("inline-thinking-text"); if (el) el.textContent = st.thinkingLabel; });
  window.CaliBrain.setResearchListener(() => render());
  window.__caliRefreshChat = () => { if (st.chatOpen) renderChatFeed(); render(); };
  window.__caliOpenCanvasDirect = (id) => { closeVoiceHud(); openCanvas(id); };
  window.__caliOpenSightDirect = (mode) => { closeVoiceHud(); openSight(mode); };
  window.__caliSetNightModeDirect = (en) => setGlobalStealth(Boolean(en));
  if ($("btn-appearance-quick")) $("btn-appearance-quick").addEventListener("click", () => { st.pillar = "settings"; st.setTab = "privacy"; render(); });
  window.CaliBrain.setUiActionListener((type, p) => {
    if (type === "open_sight") openSight(p && p.mode);
    else if (type === "open_voice") openVoiceHud();
    else if (type === "open_canvas" && p && p.id) openCanvas(p.id);
    else if (type === "set_stealth") setGlobalStealth(Boolean(p && p.enabled));
  });
  window.CaliVault.onSync(() => render());
  if (window.CaliLink) window.CaliLink.onChange((ev) => {
    if (ev && ev.type === "disconnected_alert" && ev.status) {
      const txt = ev.status.partnerName + " has been disconnected for " + ev.status.minsAgo + "m";
      toast(txt);
      if (window.CaliBrain.showLocalNotification) window.CaliBrain.showLocalNotification({ title: "Cali Link Alert", body: txt, urgent: true });
    } else if (ev && ev.kind === "sos") {
      toast("EMERGENCY SOS received!");
      if (window.CaliBrain.showLocalNotification) window.CaliBrain.showLocalNotification({ title: "EMERGENCY SOS", body: "Tap to view exact location and landmarks.", urgent: true });
    } else if (ev && ev.type === "incoming_alert") {
      toast(ev.kind === "sos" ? "EMERGENCY SOS received!" : (ev.kind === "sos_clear" ? (ev.from + " canceled SOS (Safe)") : ("From " + ev.from + ": " + ev.text)));
      if (window.CaliBrain.showLocalNotification) window.CaliBrain.showLocalNotification({ title: ev.kind === "sos" ? ("EMERGENCY SOS from " + ev.from) : ("Message from " + ev.from + "'s Cali"), body: ev.text, urgent: ev.kind === "sos" });
      const bNow = window.CaliVault.getBrain(); if (bNow) syncWidgetThemeAndAlerts(bNow);
    } else if (ev && ev.kind === "message") {
      toast("New message via Cali Link");
      const b0 = window.CaliVault.getBrain();
      const lm = b0 && b0.workspace && b0.workspace.cali_link && b0.workspace.cali_link.messages && b0.workspace.cali_link.messages[0];
      if (lm && window.CaliBrain.showLocalNotification) window.CaliBrain.showLocalNotification({ title: "From " + lm.from + "'s Cali", body: lm.text });
    }
    render();
  });

  async function onAppVisible() {
    if (!window.CaliVault.isUnlocked()) return;
    await window.CaliVault.syncFromDiskIfNewer();
    st.ov = await window.CaliBrain.getOverlayStatus();  if (!isIos && !isPwa && window.CaliBrain.getMediaStatusNative) { window.CaliBrain.getMediaStatusNative().then((ms) => { if (ms && ms.ok) { st.musicPlaying = Boolean(ms.musicActive); if (st.musicPlaying) st.musicEverActive = true; if (ms.maxVolume > 0) st.musicVolPct = Math.round((ms.volume / ms.maxVolume) * 100); if (ms.track) { st.musicTrack = String(ms.track); st.musicArtist = String(ms.artist || ""); } } }).catch(() => {}); }if (!isPwa && window.CaliBrain.getCalendarEvents) { window.CaliBrain.getCalendarEvents(7, false).then((r) => { if (r && r.ok && Array.isArray(r.events)) { st.calEvents = r.events;  } }).catch(() => {}); }
    if (window.CaliLink && window.CaliLink.isPaired()) { window.CaliLink.pullUpdates().catch(() => {}); window.CaliLink.publishPresence().catch(() => {}); }
    await handlePendingScreenPeek();
    render();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") onAppVisible(); });
  window.addEventListener("focus", onAppVisible);
  if (capPlugins.App && capPlugins.App.addListener) {
    capPlugins.App.addListener("appStateChange", ({ isActive }) => { if (isActive) onAppVisible(); });
    capPlugins.App.addListener("appUrlOpen", async ({ url }) => {
      const rawU = String(url || "");
      const lowU = rawU.toLowerCase();
      if (lowU.includes("cali://health")) {
        const parsed = window.CaliBrain && window.CaliBrain.parseHealthDeepLink ? window.CaliBrain.parseHealthDeepLink(rawU) : null;
        if (parsed && window.CaliVault && window.CaliVault.isUnlocked()) {
          await window.CaliBrain.ingestHealthTelemetry(parsed).catch(() => {});
          render(); toast("Smartwatch health vitals synced");
        } else if (parsed) {
          window.__caliPendingHealth = parsed;
        }
        return;
      }
      if (lowU.includes("cali://sync-link")) { if (window.CaliLink && window.CaliLink.isPaired()) { await window.CaliLink.publishPresence().catch(() => {}); await window.CaliLink.pullUpdates().catch(() => {}); toast("Cali Link synced"); } return; }
      if (lowU.includes("cali://run-automation")) {
        if (window.CaliVault && window.CaliVault.isUnlocked() && window.CaliBrain.evaluateDueAutomations) {
          const r = await window.CaliBrain.evaluateDueAutomations({ force: true }).catch(() => []);
          render(); toast(r.length ? ("Ran " + r.length + " automation(s)") : "No active automations");
        }
        return;
      }
      const u = String(url || "").toLowerCase();
      const act = u.includes("voice-overlay") ? "voice_overlay" : (u.includes("voice") ? "voice" : (u.includes("link") ? "cali_link" : (u.includes("sos") ? "sos_trigger" : (u.includes("sight") || u.includes("camera") ? "sight" : (u.includes("chat") ? "chat" : "")))));
      if (!act) return;
      if (window.CaliVault.isUnlocked()) executeLaunchAction(act, false);
      else st.pendingAction = act;
    });
    capPlugins.App.addListener("backButton", () => {
      if (st.sightOpen) closeSight();
      else if (st.voiceOpen) closeVoiceHud();
      else if (st.detailOpen) closeDetail();
      else if (st.historyOpen) { st.historyOpen = false; $("overlay-history").classList.add("hidden"); }
      else if (st.cvOpen) closeCanvas();
      else if (st.chatOpen) closeChat();
      else if (st.pillar !== "home") { st.pillar = "home"; render(); }
      else if (capPlugins.App.minimizeApp) capPlugins.App.minimizeApp();
    });
  }
  if (capPlugins.CaliNative && capPlugins.CaliNative.addListener) {
    capPlugins.CaliNative.addListener("launchAction", ({ action, popup }) => {
      if (window.CaliVault.isUnlocked()) executeLaunchAction(action, popup);
      else { st.pendingAction = action; st.pendingPopup = Boolean(popup); }
    });
  }

  if ($("btn-quick-tools")) {
    $("btn-quick-tools").addEventListener("click", async () => {
      st.ov = await window.CaliBrain.getOverlayStatus().catch(() => st.ov);
      const opts = [
        { value: "camera", label: "Open Camera Guide" },
        ...(!isIos && !isPwa ? [
          { value: "screen", label: "Inspect Current Screen" },
          { value: "bubble", label: st.ov && st.ov.orbRunning ? "Turn Off Floating Bubble" : "Turn On Floating Bubble" }
        ] : []),
        ...(navigator.wakeLock ? [{ value: "hud", label: st.hudWakeLock ? "Allow Screen to Sleep" : "Keep Screen Awake" }] : [])
      ];
      openCodedPicker("Quick Tools", opts, "", async (val) => {
        if (val === "camera") openSight("guide");
        else if (val === "screen") window.CaliBrain.triggerScreenPeekNative();
        else if (val === "bubble") {
          if (!st.ov.overlayGranted) { toast("Allow Display Over Other Apps first"); await window.CaliBrain.requestOverlayPermission(); return; }
          const next = !st.ov.orbRunning; await window.CaliBrain.setFloatingOrbRunning(next); st.ov = await window.CaliBrain.getOverlayStatus();
          toast(next ? "Floating Bubble Active" : "Floating Bubble Off");
        } else if (val === "hud") {
          if (st.hudWakeLock) { try { await st.hudWakeLock.release(); } catch {} st.hudWakeLock = null; toast("Screen Stay-On Off"); }
          else { try { st.hudWakeLock = await navigator.wakeLock.request("screen"); toast("Screen will stay awake"); } catch { toast("Unavailable"); } }
        }
      });
    });
  }

  if ($("btn-chat-more")) {
    $("btn-chat-more").addEventListener("click", () => {
      const opts = [
        { value: "photo", label: "Attach Photo from Library" },
        { value: "camera", label: "Open Camera Guide" },
        ...(!isIos && !isPwa ? [{ value: "screen", label: "Inspect Screen" }] : []),
        { value: "new", label: "Start New Chat Thread" }
      ];
      openCodedPicker("Chat Actions", opts, "", async (val) => {
        if (val === "photo" && $("chat-img-input")) $("chat-img-input").click();
        else if (val === "camera") openSight("guide");
        else if (val === "screen") window.CaliBrain.triggerScreenPeekNative();
        else if (val === "new") { await window.CaliVault.createChatThread("New Chat"); st.chatChips = []; renderChatFeed(); toast("New chat started"); }
      });
    });
  }

  if ($("btn-cv-actions")) {
    $("btn-cv-actions").addEventListener("click", () => {
      openCodedPicker("Export Project", [
        { value: "copy", label: "Copy Full Code / Text" },
        { value: "stenn", label: "Copy Formatted Snippet" },
        { value: "share", label: "Save or Share File" },
        { value: "delete", label: "Delete Project" }
      ], "", async (val) => {
        const b = window.CaliVault.getBrain(), a = b && b.workspace.artifacts.find((x) => x.id === st.cvArtId);
        if (!a) return;
        if (val === "copy") { await window.CaliBrain.copyToClipboardNative(a.content || ""); toast("Copied"); }
        else if (val === "stenn") { await window.CaliBrain.copyToClipboardNative(window.CaliBrain.formatStennSnippet(a)); toast("Copied snippet"); }
        else if (val === "share") { await window.CaliBrain.exportArtifactToDevice(a); toast("Saved"); } else if (val === "delete") { openConfirmSheet("Delete project?", "Permanently remove \"" + a.title + "\"?", "Delete", async () => { b.workspace.artifacts = b.workspace.artifacts.filter((x) => x.id !== a.id); await window.CaliVault.seal(); closeCanvas(); toast("Project deleted"); }); }
      });
    });
  }

  ["overlay-chat", "overlay-history", "overlay-canvas", "overlay-detail", "overlay-voice"].forEach((ovId) => {
    const el = $(ovId);
    if (!el) return;
    let startY = null;
    el.addEventListener("touchstart", (e) => {
      const head = e.target.closest(".overlay-head, .grab-handle, #voice-morph-wrap");
      if (head && e.touches.length === 1) startY = e.touches[0].clientY;
      else startY = null;
    }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (startY === null || !e.changedTouches.length) return;
      const dy = e.changedTouches[0].clientY - startY;
      startY = null;
      if (dy > 85) {
        if (ovId === "overlay-chat") closeChat();
        else if (ovId === "overlay-history") { st.historyOpen = false; $("overlay-history").classList.add("hidden"); }
        else if (ovId === "overlay-canvas") closeCanvas();
        else if (ovId === "overlay-detail") closeDetail();
        else if (ovId === "overlay-voice") closeVoiceHud();
      }
    }, { passive: true });
  });

  $("btn-ask-cali").setAttribute("aria-label", "Tap to Chat, Hold for Live Voice");

  async function runV110IdleChecks() {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b) return;
    if (!isIos && !isPwa && window.CaliBrain.getMediaStatusNative) {
      const ms = await window.CaliBrain.getMediaStatusNative().catch(() => null);
      const active = Boolean(ms && ms.musicActive);
      if (active) st.musicEverActive = true;
      if (ms && ms.maxVolume > 0) st.musicVolPct = Math.round((ms.volume / ms.maxVolume) * 100);
      if (active !== st.musicPlaying || st.musicVolPct !== null) { st.musicPlaying = active; if (st.pillar === "home") render(); }
    }
    try {
      const tel = st.telemetry || await window.CaliBrain.getNativeTelemetry().catch(() => null);
      const lastD = b.self_model && b.self_model.last_dream_at ? new Date(b.self_model.last_dream_at).getTime() : 0;
      if (tel && tel.isCharging && (Date.now() - lastD > 24 * 3600 * 1000)) {
        window.CaliBrain.runDreamConsolidation({ workerOnly: true }).catch(() => {});
        if (window.CaliBrain.refreshOwnerProfileSummary) window.CaliBrain.refreshOwnerProfileSummary().catch(() => {});
      }
    } catch {}
  }
  setTimeout(runV110IdleChecks, 3500);
  setTimeout(() => { if (window.CaliVault && window.CaliVault.isUnlocked()) { if (window.CaliBrain.evaluateScheduledTasks) window.CaliBrain.evaluateScheduledTasks().then((r) => { if (r && r.length) render(); }).catch(() => {}); if (window.CaliBrain.runProactiveHeartbeat) window.CaliBrain.runProactiveHeartbeat().then((r) => { if (r && r.status === "nudge") render(); }).catch(() => {}); } }, 6500);

  if (window.visualViewport) {
    const syncVv = () => {
      const vv = window.visualViewport;
      const kbOpen = (window.innerHeight - vv.height) > 110;
      if (kbOpen) {
        document.documentElement.style.setProperty("--vvh-kb", Math.round(vv.height) + "px");
        document.documentElement.style.setProperty("--vv-top", Math.max(0, Math.round(vv.offsetTop)) + "px");
      } else {
        document.documentElement.style.removeProperty("--vvh-kb");
        document.documentElement.style.setProperty("--vv-top", "0px");
      }
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      const feed = $("chat-feed");
      if (feed && st.chatOpen) feed.scrollTop = feed.scrollHeight;
    };
    window.visualViewport.addEventListener("resize", syncVv);
    window.visualViewport.addEventListener("scroll", syncVv);
    window.addEventListener("orientationchange", () => setTimeout(syncVv, 220));
    syncVv();
  }

  ["gesturestart", "gesturechange", "gestureend"].forEach((evt) => {
    document.addEventListener(evt, (e) => {
      if (e.target && e.target.tagName === "CANVAS") return;
      e.preventDefault();
    }, { passive: false });
  });
  let _lastTapTs = 0;
  document.addEventListener("touchend", (e) => {
    if (e.target && (e.target.tagName === "CANVAS" || e.target.closest("input, textarea, select"))) return;
    const now = Date.now();
    if (now - _lastTapTs < 280) e.preventDefault();
    _lastTapTs = now;
  }, { passive: false });

  window.addEventListener("caliKeyboardChange", (ev) => {
    const h = (ev && ev.detail && Number(ev.detail.height)) || 0;
    document.body.classList.toggle("kb-open", h > 80);
    if (h > 80) {
      setTimeout(() => {
        const ae = document.activeElement;
        if (ae && typeof ae.scrollIntoView === "function") {
          try { ae.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
        }
        const feed = $("chat-feed");
        if (feed && st.chatOpen) feed.scrollTop = feed.scrollHeight;
      }, 90);
    }
  });
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (!el || !el.matches || !el.matches("input, textarea")) return;
    setTimeout(() => {
      try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
      const feed = $("chat-feed");
      if (feed && st.chatOpen) feed.scrollTop = feed.scrollHeight;
    }, 240);
  });

  (async () => {
    applyThemeTokens();
    startAnimationLoop();
    st.hasVault = await window.CaliVault.hasStoredVault();
    st.authMode = st.hasVault ? "unlock" : "onboard";
    const [bio, ov] = await Promise.all([window.CaliVault.getBiometricStatus(), window.CaliBrain.getOverlayStatus()]);
    st.bioAvail = Boolean(bio.available); st.bioEnrolled = Boolean(bio.enrolled); st.ov = ov;
    if (capPlugins.CaliNative && capPlugins.CaliNative.consumeLaunchAction) {
      try { const la = await capPlugins.CaliNative.consumeLaunchAction(); if (la && la.action) { st.pendingAction = la.action; st.pendingPopup = Boolean(la.popup); } } catch {}
    }
    if (ov.isPopup || st.pendingPopup) applyPopupHost(true);
    renderAuth();
    let autoUnlocked = false;
    if (st.hasVault && capPlugins.CaliNative && capPlugins.CaliNative.getVolatileSession) {
      try {
        const vs = await capPlugins.CaliNative.getVolatileSession();
        if (vs && vs.hasSession && vs.secret) {
          await window.CaliVault.unlock(vs.secret, null);
          autoUnlocked = true;
          await onVaultUnlocked();
        }
      } catch {}
    }
    if (!autoUnlocked && st.hasVault && st.bioAvail && st.bioEnrolled) {
      setTimeout(() => { if (!window.CaliVault.isUnlocked()) triggerBiometricUnlock(); }, 260);
    }
  })();
})();
