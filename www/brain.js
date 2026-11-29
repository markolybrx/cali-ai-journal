(function () {
  "use strict";
  let poolIdx = 0;
  let greetingCache = { key: "", text: "", at: 0 };
  const recentTurns = [];
  const webMicroCache = new Map();
  const keyHealth = new Map();
  const activeWakeTimers = new Map();
  let researchListener = null;
  let uiActionListener = null;

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function uid(prefix) { return prefix + "_" + Math.random().toString(36).slice(2, 10); }
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function emitResearchUpdate() { if (typeof researchListener === "function") { try { researchListener(); } catch {} } }
  function emitUiAction(type, payload) { if (typeof uiActionListener === "function") { try { uiActionListener(type, payload); } catch {} } }

  function getLocalTimeContext() {
    const now = new Date();
    const hr = now.getHours();
    const timeOfDay = hr < 5 ? "late night" : hr < 12 ? "morning" : hr < 17 ? "afternoon" : hr < 21 ? "evening" : "night";
    let tz = "Local";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local"; } catch {}
    const localTime = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
    const localDate = now.toLocaleDateString([], { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const offsetMin = -now.getTimezoneOffset();
    const sign = offsetMin >= 0 ? "+" : "-";
    const offH = String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, "0");
    const offM = String(Math.abs(offsetMin) % 60).padStart(2, "0");
    return { local_date: localDate, local_time: localTime, hour_24: hr, time_of_day: timeOfDay, timezone: tz, utc_offset: `${sign}${offH}:${offM}` };
  }

  // ---------- SMART KEY POOL QUOTA LEDGER (K0-K4 HANDOFF) ----------
  function getKeyEntry(key) {
    if (!keyHealth.has(key)) keyHealth.set(key, { timestamps: [], cooldownUntil: 0, lastStatus: 200 });
    return keyHealth.get(key);
  }
  function recordKeyHit(key, status, retryAfterSec) {
    const e = getKeyEntry(key), now = Date.now();
    e.timestamps = e.timestamps.filter((t) => now - t < 60000);
    e.timestamps.push(now); e.lastStatus = status;
    if (status === 429) e.cooldownUntil = Math.max(e.cooldownUntil, now + Math.max(30, Number(retryAfterSec || 65)) * 1000);
    else if (status === 503 || status >= 500) e.cooldownUntil = Math.max(e.cooldownUntil, now + 22000);
    else if (status >= 200 && status < 300 && e.timestamps.length >= 12) e.cooldownUntil = Math.max(e.cooldownUntil, now + 15000);
  }
  function getKeyCooldownRemainingMs(key) { return Math.max(0, getKeyEntry(key).cooldownUntil - Date.now()); }
  function getAllKeys(brain, preferWorker) {
    const k0 = (brain && brain.keys && brain.keys.K0 ? brain.keys.K0 : "").trim();
    const pool = (brain && brain.keys && Array.isArray(brain.keys.pool)) ? brain.keys.pool.map((x) => String(x || "").trim()).filter(Boolean) : [];
    let ordered = [];
    if (preferWorker && pool.length > 0) { const start = poolIdx % pool.length; poolIdx++; ordered = [...pool.slice(start), ...pool.slice(0, start), k0]; }
    else ordered = [k0, ...pool];
    return Array.from(new Set(ordered.filter(Boolean))).sort((a, b) => {
      const ca = getKeyCooldownRemainingMs(a), cb = getKeyCooldownRemainingMs(b);
      if ((ca === 0) !== (cb === 0)) return ca === 0 ? -1 : 1;
      if (ca !== cb) return ca - cb;
      return getKeyEntry(a).timestamps.length - getKeyEntry(b).timestamps.length;
    });
  }
  function getSoonestKeyRefreshMs(brain) {
    const keys = getAllKeys(brain, true); if (!keys.length) return 60000;
    const minWait = Math.min(...keys.map((k) => getKeyCooldownRemainingMs(k)));
    return minWait > 0 ? minWait : 45000;
  }

  // ---------- DYNAMIC LIVE MODEL AUTO-DETECTION (ZERO HARDCODED MODELS) ----------
  function scoreFreeFriendlyChatModel(id) {
    const s = String(id || "").toLowerCase(); let score = 0;
    if (s.includes("flash-lite")) score += 50; else if (s.includes("flash")) score += 40; else if (s.includes("gemma")) score += 30; else if (s.includes("pro")) score += 10;
    if (s.includes("latest")) score += 8; if (s.includes("exp") || s.includes("preview")) score -= 6; if (s.includes("thinking")) score -= 4;
    return score;
  }
  function scoreVoiceModel(id) {
    const s = String(id || "").toLowerCase(); let score = 0;
    if (s.includes("live")) score += 50; if (s.includes("native-audio")) score += 35; if (s.includes("flash")) score += 20; if (s.includes("exp") || s.includes("preview")) score -= 5;
    return score;
  }
  function isFreeTierFriendly(id) { const s = String(id || "").toLowerCase(); return s.includes("flash") || s.includes("lite") || s.includes("gemma") || s.includes("live"); }

  async function fetchAvailableModels(brain, opts) {
    const o = opts || {}, keys = getAllKeys(brain, false);
    if (!keys.length) throw new Error("Add at least one API key (K0) before auto-detecting models.");
    let rawModels = null, lastErr = null;
    for (const key of keys) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(key)}`, { headers: { "x-goog-api-key": key } });
        if (!res.ok) { const txt = await res.text().catch(() => ""); lastErr = new Error(`Models API HTTP ${res.status}${txt ? ": " + txt.slice(0, 120) : ""}`); continue; }
        const data = await res.json();
        if (Array.isArray(data && data.models)) { rawModels = data.models; break; }
      } catch (err) { lastErr = err; }
    }
    if (!rawModels) throw lastErr || new Error("Could not fetch models from your API key.");
    const chatList = [], voiceList = [], excludeChatRx = /embedding|imagen|veo|aqa|tts|native-audio|robotics|computer-use|bisociat|attribution/i;
    for (const m of rawModels) {
      const id = String(m.name || "").replace(/^models\//i, "").trim(); if (!id) continue;
      const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      const freeFriendly = isFreeTierFriendly(id);
      if (o.freeOnly && !freeFriendly) continue;
      const entry = { id, displayName: String(m.displayName || id), freeFriendly };
      if (methods.includes("generateContent") && !excludeChatRx.test(id)) chatList.push(entry);
      if (methods.includes("bidiGenerateContent") || /live|native-audio/i.test(id)) voiceList.push(entry);
    }
    chatList.sort((a, b) => scoreFreeFriendlyChatModel(b.id) - scoreFreeFriendlyChatModel(a.id) || b.id.localeCompare(a.id));
    voiceList.sort((a, b) => scoreVoiceModel(b.id) - scoreVoiceModel(a.id) || b.id.localeCompare(a.id));
    const mod = brain.profile.models;
    mod.availableChat = chatList; mod.availableVoice = voiceList; mod.lastSyncedAt = new Date().toISOString();
    if (o.autoSelect !== false) {
      if (!mod.chatPrimary && chatList[0]) mod.chatPrimary = chatList[0].id;
      if (!mod.chatSecondary && chatList.length > 1) { const alt = chatList.find((x) => x.id !== mod.chatPrimary); if (alt) mod.chatSecondary = alt.id; }
      if (!mod.voicePrimary && voiceList[0]) mod.voicePrimary = voiceList[0].id;
      if (!mod.voiceSecondary && voiceList.length > 1) { const altV = voiceList.find((x) => x.id !== mod.voicePrimary); if (altV) mod.voiceSecondary = altV.id; }
    }
    await window.CaliVault.seal();
    return { chat: chatList, voice: voiceList, models: mod };
  }

  async function getChatModelCandidates(brain) {
    const mod = brain.profile.models || {};
    let list = [mod.chatPrimary, mod.chatSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    if (list.length === 0) { await fetchAvailableModels(brain, { freeOnly: true, autoSelect: true }); list = [brain.profile.models.chatPrimary, brain.profile.models.chatSecondary].map((x) => String(x || "").trim()).filter(Boolean); }
    if (list.length === 0) throw new Error("No Chat model configured. Open Control Center -> Brain -> Detect Free.");
    return Array.from(new Set(list));
  }

  async function getVoiceCandidates(brain) {
    const mod = brain.profile.models || {};
    let models = [mod.voicePrimary, mod.voiceSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    if (models.length === 0) { await fetchAvailableModels(brain, { freeOnly: true, autoSelect: true }); models = [brain.profile.models.voicePrimary, brain.profile.models.voiceSecondary].map((x) => String(x || "").trim()).filter(Boolean); }
    const keys = getAllKeys(brain, false);
    if (!keys.length) throw new Error("Add your API key (K0) in Control Center first.");
    if (!models.length) throw new Error("No Live Voice model detected. Open Control Center -> Brain -> Detect Free.");
    const combos = [];
    for (let mi = 0; mi < models.length; mi++) for (let ki = 0; ki < keys.length; ki++) combos.push({ model: models[mi], key: keys[ki], isFailover: mi > 0 || ki > 0, keySlot: ki === 0 ? "K0" : `K${ki}` });
    return combos;
  }

  async function callGeminiWithFailover(brain, sysPrompt, payloadObj, imgDataUrl, opts) {
    const o = opts || {}, keys = getAllKeys(brain, Boolean(o.preferWorker));
    if (!keys.length) throw new Error("Add your API key (K0) in Control Center first.");
    const models = await getChatModelCandidates(brain);
    const parts = [{ text: typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj) }];
    if (imgDataUrl) {
      const m = String(imgDataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }
    const genCfg = o.plainText
      ? { temperature: o.temperature ?? 0.72, maxOutputTokens: o.maxTokens || 100 }
      : { temperature: o.temperature ?? 0.42, maxOutputTokens: o.maxTokens || 2048, responseMimeType: "application/json" };
    let lastErrorMsg = "No response from Gemini API.", quotaExhausted = true;
    for (let mIdx = 0; mIdx < models.length; mIdx++) {
      const model = models[mIdx];
      for (let kIdx = 0; kIdx < keys.length; kIdx++) {
        const apiKey = keys[kIdx];
        if (o.skipCoolingKeys && getKeyCooldownRemainingMs(apiKey) > 0) continue;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const ctrl = new AbortController(), tm = setTimeout(() => ctrl.abort(), o.timeoutMs || 14000); if (window.__caliThinkingEmit) window.__caliThinkingEmit("Asking " + (kIdx === 0 ? "K0" : "K" + kIdx) + " (" + model + ")..."); if (window.__caliActiveAbortCtrl) { const ac = window.__caliActiveAbortCtrl; if (ac.signal.aborted) ctrl.abort(); else ac.signal.addEventListener("abort", () => ctrl.abort(), { once: true }); }
        try {
          const bodyObj = { contents: [{ role: "user", parts }], generationConfig: genCfg };
          if (sysPrompt) bodyObj.systemInstruction = { parts: [{ text: sysPrompt }] };
          const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body: JSON.stringify(bodyObj), signal: ctrl.signal });
          clearTimeout(tm);
          if (!res.ok) {
            recordKeyHit(apiKey, res.status, res.headers.get("retry-after"));
            const errTxt = await res.text().catch(() => "");
            lastErrorMsg = `${model} (HTTP ${res.status}): ${errTxt.slice(0, 120)}`;
            if (res.status !== 429 && res.status !== 503 && res.status < 500) quotaExhausted = false; if (window.__caliThinkingEmit) window.__caliThinkingEmit((kIdx === 0 ? "K0" : "K" + kIdx) + " hit HTTP " + res.status + " -> failing over..."); if (window.__caliThinkingEmit) window.__caliThinkingEmit((kIdx === 0 ? "K0" : "K" + kIdx) + " hit HTTP " + res.status + " -> failing over...");
            if (res.status === 404 || res.status === 400) break;
            await sleep(220); continue;
          }
          recordKeyHit(apiKey, 200);
          const data = await res.json();
          const raw = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          if (!raw) { lastErrorMsg = `${model} returned empty output.`; continue; }
          const parsed = o.plainText ? raw.replace(/^["']|["']$/g, "").trim() : JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim());
          return { data: parsed, model, usedFailover: mIdx > 0 || kIdx > 0, keySlot: kIdx === 0 ? "K0" : `K${kIdx}` };
        } catch (err) { clearTimeout(tm); lastErrorMsg = `${model}: ${err && err.message ? err.message : "Network/Timeout"}`; await sleep(180); }
      }
    }
    if (!imgDataUrl && brain && brain.keys && brain.keys.emergencyProvider && brain.keys.emergencyProvider.enabled && brain.keys.emergencyProvider.apiKey) {
      try {
        const ep = brain.keys.emergencyProvider;
        const base = String(ep.baseUrl || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
        const epModel = String(ep.model || "llama-3.3-70b-versatile").trim();
        const msgs = [];
        if (sysPrompt) msgs.push({ role: "system", content: sysPrompt });
        msgs.push({ role: "user", content: typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj) });
        const epBody = { model: epModel, messages: msgs, temperature: o.temperature ?? 0.42, max_tokens: o.maxTokens || 2048 };
        if (!o.plainText) epBody.response_format = { type: "json_object" };
        const epRes = await fetch(base + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + ep.apiKey.trim() }, body: JSON.stringify(epBody) });
        if (epRes.ok) {
          const epJson = await epRes.json();
          const rawEp = String(epJson?.choices?.[0]?.message?.content || "").trim();
          if (rawEp) {
            const parsedEp = o.plainText ? rawEp : JSON.parse(rawEp.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim());
            return { data: parsedEp, model: epModel + " (Emergency)", usedFailover: true, keySlot: "BACKUP" };
          }
        }
      } catch {}
    }
    const outErr = new Error(`All configured models & keys paused (${lastErrorMsg})`);
    outErr.isQuotaOrCapacity = quotaExhausted;
    throw outErr;
  }

  // ---------- FLOATING ORB, ACCESSIBILITY SCREEN PEEK & VOICE SERVICE BRIDGES ----------
  async function getOverlayStatus() {
    const { CaliNative } = getPlugins();
    if (!CaliNative || !CaliNative.getOverlayStatus) {
      return { nativeAvailable: false, overlayGranted: false, accessibilityEnabled: false, orbRunning: false, ringerSilent: false, dndActive: false, isPopup: false };
    }
    try { const s = await CaliNative.getOverlayStatus(); return { nativeAvailable: true, ...s }; } catch {
      return { nativeAvailable: false, overlayGranted: false, accessibilityEnabled: false, orbRunning: false, ringerSilent: false, dndActive: false, isPopup: false };
    }
  }
  async function requestOverlayPermission() { const { CaliNative } = getPlugins(); if (CaliNative && CaliNative.requestOverlayPermission) return await CaliNative.requestOverlayPermission(); return { ok: false }; }
  async function openAccessibilitySettings() { const { CaliNative } = getPlugins(); if (CaliNative && CaliNative.openAccessibilitySettings) return await CaliNative.openAccessibilitySettings(); return { ok: false }; }
  async function setFloatingOrbRunning(enable) {
    const { CaliNative } = getPlugins();
    if (!CaliNative) return { ok: false, error: "Requires installed Android APK." };
    const brain = window.CaliVault.getBrain();
    if (enable) {
      const r = await CaliNative.startFloatingOrb();
      if (r && r.ok && brain) { brain.profile.prefs.floatingOrbEnabled = true; await window.CaliVault.seal(); }
      return r || { ok: false };
    } else {
      const r = await CaliNative.stopFloatingOrb();
      if (brain) { brain.profile.prefs.floatingOrbEnabled = false; await window.CaliVault.seal(); }
      return r || { ok: true };
    }
  }
  async function triggerScreenPeekNative() {
    const { CaliNative } = getPlugins();
    if (!CaliNative || !CaliNative.triggerScreenPeek) return { ok: false, error: "Screen Peek requires the installed Android APK." };
    return await CaliNative.triggerScreenPeek();
  }
  async function consumeScreenPeekNative() {
    const { CaliNative } = getPlugins();
    if (!CaliNative || !CaliNative.consumeScreenPeek) return null;
    try { const r = await CaliNative.consumeScreenPeek(); return (r && r.hasCapture) ? r : null; } catch { return null; }
  }
  async function setVoiceForegroundActive(active, modeLabel) {
    const { CaliNative } = getPlugins();
    if (!CaliNative) return;
    try {
      if (active && CaliNative.startVoiceService) await CaliNative.startVoiceService({ label: modeLabel || "Cali Live Audio Active" });
      else if (!active && CaliNative.stopVoiceService) await CaliNative.stopVoiceService();
    } catch {}
  }
  async function closePopupIfActive() {
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.closePopup) { try { await CaliNative.closePopup(); return true; } catch {} }
    return false;
  }

  // ---------- PROACTIVE SCREEN PEEK ANALYZER (DESCRIBES FIRST + TAILORED CHIPS) ----------
  async function analyzeScreenPeek(capture) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock your vault first.");
    const sysPrompt = [
      "You are Cali performing a Proactive Screen Peek over another Android app.",
      "First, briefly and clearly describe/summarize what is currently on the user's screen in 1 to 3 crisp sentences.",
      "Then proactively ask ONE short, natural question offering to help with what is shown (e.g., draft a reply, fact-check, compare prices, save to Flow/Memory, or run Deep Research).",
      "Return ONLY valid JSON: {\"description\":\"...\",\"question\":\"...\",\"suggested_replies\":[\"chip1\",\"chip2\",\"chip3\",\"chip4\"]}.",
      "Make the 3-4 suggested_replies concrete, 2-4 word actions tailored specifically to the screen content."
    ].join(" ");
    const payload = {
      user_name: brain.profile.userName || null,
      source_app_package: capture.sourcePackage || "unknown",
      extracted_screen_text: String(capture.screenText || "").slice(0, 3200),
      has_screenshot: Boolean(capture.imageDataUrl),
      local_clock: getLocalTimeContext()
    };
    const out = await callGeminiWithFailover(brain, sysPrompt, payload, capture.imageDataUrl || null, { maxTokens: 700 });
    const d = out.data || {};
    const desc = String(d.description || "I peeked at your current screen.").trim();
    const q = String(d.question || "What would you like me to do with this?").trim();
    const chips = Array.isArray(d.suggested_replies) && d.suggested_replies.length
      ? d.suggested_replies.map(String).slice(0, 4)
      : ["Explain details", "Search web", "Save to Memory", "Deep Research"];
    recentTurns.push({ role: "user", text: `[Screen Peek from ${capture.sourcePackage || "screen"}] ${String(capture.screenText || "").slice(0, 350)}` });
    recentTurns.push({ role: "cali", text: `${desc} ${q}` });
    if (recentTurns.length > 10) recentTurns.splice(0, recentTurns.length - 10);
    return { message: `${desc}\n\n${q}`, chips, model: out.model, usedFailover: out.usedFailover, keySlot: out.keySlot };
  }

  // ---------- CALI SIGHT (LIVE CAMERA GUIDE & OBJECT VERIFIER) ----------
  function getSightSystemInstruction(brain, mode) {
    const name = brain && brain.profile && brain.profile.userName ? brain.profile.userName : "the user";
    const tc = getLocalTimeContext();
    const safetyRule = "HONESTY & SAFETY GUARDRAIL: You are a supplementary everyday visual assistant, NOT a replacement for a white cane, guide dog, or primary mobility aid in traffic or hazardous stairs. If the camera frame is blurry, too dark, obstructed, or cut off, NEVER guess — immediately say it is too blurry or dark to be certain and suggest moving closer or turning on the torch.";
    if (mode === "confirm") {
      return `You are Cali Sight in Object Verification & Reading Mode for ${name} (${tc.local_time}). Speak concisely and clearly. Confirm whether the object matches what the user asks, read text/labels/dosages/expiration dates verbatim, describe exact colors/states (e.g. switches, stove knobs, screens), and answer follow-ups immediately. ${safetyRule}`;
    }
    return `You are Cali Sight in Live Visual Guide Mode for ${name} (${tc.local_time}). Describe the immediate environment calmly and concisely using clock-face directions (12 o'clock straight ahead, 2 o'clock slightly right, 9 o'clock left) and approximate step distances. Prioritize clear paths, doorways, obstacles, steps, and landmarks only when relevant or when the scene changes. Keep responses short so the user can interrupt anytime. ${safetyRule}`;
  }

  async function analyzeSightSnapshot(imageDataUrl, mode, userQuestion) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock your vault first.");
    const sysPrompt = getSightSystemInstruction(brain, mode) + ' Return ONLY valid JSON: {"summary":"clear concise visual answer","confidence":"high|medium|low","needs_torch":false,"suggested_replies":["chip1","chip2"]}.';
    const payload = {
      mode: mode || "confirm",
      question: String(userQuestion || (mode === "guide" ? "Describe what is directly ahead of me using clock-face directions." : "Identify and describe the main object or text in front of the camera clearly.")).trim(),
      local_clock: getLocalTimeContext()
    };
    const out = await callGeminiWithFailover(brain, sysPrompt, payload, imageDataUrl, { maxTokens: 600 });
    const d = out.data || {};
    return {
      summary: String(d.summary || "Could not inspect the camera frame clearly.").trim(),
      confidence: String(d.confidence || "medium"),
      needsTorch: Boolean(d.needs_torch),
      chips: Array.isArray(d.suggested_replies) ? d.suggested_replies.map(String).slice(0, 3) : [],
      model: out.model
    };
  }

  function computeGrayDiff(prevGray, nextGray) {
    if (!prevGray || !nextGray || prevGray.length !== nextGray.length) return 100;
    let sum = 0;
    for (let i = 0; i < prevGray.length; i++) sum += Math.abs(prevGray[i] - nextGray[i]);
    return sum / prevGray.length;
  }

  // ---------- SMART HOME WIDGET (RETAINED) & RESEARCH NOTIFICATIONS ----------
  async function syncHomeWidget(brain, extra) {
    const { CaliNative } = getPlugins();
    if (!CaliNative || !CaliNative.updateWidget || !brain) return;
    const e = extra || {};
    const openTasks = (brain.workspace.tasks || []).filter((t) => !t.done && t.kind !== "note");
    const pending = (brain.workspace.pending_decisions || []).length;
    const activeJob = (brain.workspace.research_jobs || []).find((j) => j.status === "IN_PROGRESS" || j.status === "WAITING_FOR_KEY_REFRESH");
    const greeting = e.greeting || (activeJob ? `Researching: ${activeJob.topic}` : (greetingCache.text || `Ready${brain.profile.userName ? ", " + brain.profile.userName : ""}.`));
    let subline = "All caught up • Tap for silent chat";
    if (activeJob) {
      const doneCnt = (activeJob.sub_questions || []).filter((q) => q.done).length, totCnt = Math.max(1, (activeJob.sub_questions || []).length);
      subline = activeJob.status === "WAITING_FOR_KEY_REFRESH" ? `Research paused (${doneCnt}/${totCnt}) • Auto-waking` : `Deep Research ${doneCnt}/${totCnt} • Multi-key active`;
    } else if (pending > 0) subline = `${pending} pending decision${pending > 1 ? "s" : ""} waiting`;
    else if (openTasks.length > 0) subline = `Next: ${String(openTasks[0].text).slice(0, 42)}`;
    try {
      await CaliNative.updateWidget({ greeting: String(greeting).slice(0, 90), subline: String(subline).slice(0, 80), pendingCount: pending, quietMode: Boolean(brain.profile.prefs && brain.profile.prefs.quietHours), researchActive: Boolean(activeJob) });
    } catch {}
  }

  async function updateResearchNotificationNative(title, body, progress, max, done) {
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.updateResearchNotification) { try { await CaliNative.updateResearchNotification({ title, body, progress, max, done: Boolean(done) }); } catch {} }
  }

  // ---------- WEB SEARCH, WEBPAGE FETCH & DEMOLAB DEEP RESEARCH ----------
  function decodeHtmlEntities(s) { return String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&nbsp;/g, " "); }
  function stripHtmlToText(html) { return decodeHtmlEntities(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim(); }

  async function performWebSearch(query) {
    const cleanQ = String(query || "").trim(); if (!cleanQ) return { ok: false, error: "Empty query" };
    const cacheKey = "s:" + cleanQ.toLowerCase(), cached = webMicroCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.val;
    try {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`, { CapacitorHttp } = getPlugins();
      let html = "";
      if (CapacitorHttp && CapacitorHttp.get) { const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } }); html = String(res.data || ""); }
      else html = await (await fetch(url)).text();
      const results = [], titleRx = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, snipRx = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\//gi, titles = [], snips = [];
      let m;
      while ((m = titleRx.exec(html)) && titles.length < 5) { let href = decodeHtmlEntities(m[1] || ""); const uddg = href.match(/[?&]uddg=([^&]+)/); if (uddg && uddg[1]) { try { href = decodeURIComponent(uddg[1]); } catch {} } const title = stripHtmlToText(m[2] || ""); if (title && href) titles.push({ title, url: href }); }
      while ((m = snipRx.exec(html)) && snips.length < 5) snips.push(stripHtmlToText(m[1] || ""));
      for (let i = 0; i < titles.length; i++) results.push({ title: titles[i].title, url: titles[i].url, snippet: snips[i] || "" });
      const val = { ok: true, query: cleanQ, results }; webMicroCache.set(cacheKey, { at: Date.now(), val }); return val;
    } catch (err) { return { ok: false, query: cleanQ, error: err.message }; }
  }

  async function fetchWebpageText(targetUrl) {
    const rawUrl = String(targetUrl || "").trim(); if (!/^https?:\/\//i.test(rawUrl)) return { ok: false, error: "Invalid URL" };
    const cacheKey = "p:" + rawUrl, cached = webMicroCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 20 * 60 * 1000) return cached.val;
    try {
      const { CapacitorHttp } = getPlugins(); let html = "";
      if (CapacitorHttp && CapacitorHttp.get) { const res = await CapacitorHttp.get({ url: rawUrl, connectTimeout: 6000, readTimeout: 6000, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } }); html = String(res.data || ""); }
      else { const ctrl = new AbortController(), tm = setTimeout(() => ctrl.abort(), 6000); const res = await fetch(rawUrl, { signal: ctrl.signal }); clearTimeout(tm); html = await res.text(); }
      const val = { ok: true, url: rawUrl, excerpt: stripHtmlToText(html).slice(0, 2600) }; webMicroCache.set(cacheKey, { at: Date.now(), val }); return val;
    } catch (err) { return { ok: false, url: rawUrl, error: err.message }; }
  }

  function renderResearchCheckpointMd(job) {
    const lines = [`# Deep Research: ${job.topic}`, "", `- **Status:** ${job.status}`, `- **Started:** ${job.created_at}`, `- **Updated:** ${job.updated_at}`, job.resume_after ? `- **Auto-Wake Resume After:** ${job.resume_after}` : "", "", "## Sub-Questions Checklist", ...(job.sub_questions || []).map((q, idx) => `- [${q.done ? "x" : " "}] **Q${idx + 1}:** ${q.question}${q.done && q.key_slot ? ` *(via ${q.key_slot})*` : ""}`), ""].filter((x) => x !== null);
    if (job.final_report) lines.push("## Synthesized Report", "", job.final_report, "");
    else {
      lines.push("## Verified Evidence & Primary-Source Notes", "");
      for (const q of (job.sub_questions || [])) { if (!q.done) continue; lines.push(`### ${q.question}`, q.findings || "(No verified facts found)", ""); if (Array.isArray(q.sources) && q.sources.length) lines.push("**Sources:** " + q.sources.map((s) => `[${s.title || s.url}](${s.url})`).join(" • "), ""); }
      if (job.notes) lines.push("## Resume State", job.notes, "");
    }
    return lines.join("\n");
  }

  async function persistResearchCheckpoint(brain, job) {
    job.updated_at = new Date().toISOString();
    const md = renderResearchCheckpointMd(job), slug = String(job.topic || "research").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "topic";
    const art = await createOrUpdateArtifact(brain, { id: job.artifact_id || null, title: `Research: ${job.topic}`, filename: `research-${slug}.md`, format: "md", content: md });
    job.artifact_id = art.id;
    const { Filesystem } = getPlugins();
    if (Filesystem && Filesystem.writeFile) { try { await Filesystem.writeFile({ path: `Cali/Research/research-${slug}.md`, data: md, directory: "DOCUMENTS", encoding: "utf8", recursive: true }); } catch {} }
    await window.CaliVault.seal(); await syncHomeWidget(brain); emitResearchUpdate();
  }

  function scheduleAutoWakeForJob(jobId, delayMs) {
    const safeDelay = Math.max(15000, Math.min(delayMs || 65000, 15 * 60 * 1000));
    if (activeWakeTimers.has(jobId)) clearTimeout(activeWakeTimers.get(jobId));
    activeWakeTimers.set(jobId, setTimeout(() => { activeWakeTimers.delete(jobId); if (window.CaliVault.isUnlocked()) runDeepResearchJob(jobId).catch(() => {}); }, safeDelay));
    const { CaliNative } = getPlugins();
    const bNow = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    const jNow = bNow && bNow.workspace && bNow.workspace.research_jobs ? bNow.workspace.research_jobs.find((x) => x.id === jobId) : null;
    if (CaliNative && CaliNative.scheduleResearchWake) { try { CaliNative.scheduleResearchWake({ delayMs: safeDelay, jobId, topic: jNow ? jNow.topic : "Deep Research", active: true }); } catch {} }
  }

  async function runDeepResearchJob(jobId) {
    const brain = window.CaliVault.getBrain(); if (!brain) return null;
    const job = (brain.workspace.research_jobs || []).find((j) => j.id === jobId);
    if (!job || job.status === "COMPLETED" || job.status === "CANCELED" || job._running) return job;
    job._running = true; job.status = "IN_PROGRESS"; job.resume_after = null;
    await persistResearchCheckpoint(brain, job);
    try {
      if (!Array.isArray(job.sub_questions) || job.sub_questions.length === 0) {
        await updateResearchNotificationNative("Cali Deep Research", `Planning sub-questions for "${job.topic}"...`, 1, 6, false);
        const planPrompt = "You are a Google demolab Deep Research Planner. Split the user topic into 3 to 4 crisp, non-overlapping, searchable sub-questions that require primary-source verification. Return ONLY JSON: {\"sub_questions\":[{\"question\":\"...\",\"search_query\":\"...\"}]}.";
        const planOut = await callGeminiWithFailover(brain, planPrompt, { topic: job.topic, today: getLocalTimeContext().local_date }, null, { preferWorker: true, maxTokens: 700, timeoutMs: 22000 });
        const rawQs = Array.isArray(planOut.data && planOut.data.sub_questions) ? planOut.data.sub_questions.slice(0, 4) : [{ question: job.topic, search_query: job.topic }];
        job.sub_questions = rawQs.map((q) => ({ id: uid("sq"), question: String(q.question || job.topic).trim(), search_query: String(q.search_query || q.question || job.topic).trim(), done: false, findings: "", sources: [], key_slot: "" }));
        await persistResearchCheckpoint(brain, job);
      }
      const totalSteps = job.sub_questions.length + 2, pendingQs = job.sub_questions.filter((q) => !q.done), batchSize = Math.min(Math.max(1, getAllKeys(brain, true).length), pendingQs.length, 3);
      for (let i = 0; i < pendingQs.length; i += batchSize) {
        if (job.status === "CANCELED") { job._running = false; return job; }
        const slice = pendingQs.slice(i, i + batchSize), completedCount = job.sub_questions.filter((q) => q.done).length;
        await updateResearchNotificationNative("Cali Deep Research", `Verifying sources (${completedCount}/${job.sub_questions.length}): ${job.topic}`, completedCount + 1, totalSteps, false);
        const outcomes = await Promise.allSettled(slice.map(async (sq) => {
          const searchRes = await performWebSearch(sq.search_query), topResults = (searchRes.results || []).slice(0, 2);
          const pages = await Promise.allSettled(topResults.map((r) => fetchWebpageText(r.url)));
          const evidence = topResults.map((r, idx) => ({ title: r.title, url: r.url, snippet: r.snippet, primary_excerpt: pages[idx].status === "fulfilled" && pages[idx].value.ok ? pages[idx].value.excerpt.slice(0, 1400) : "" }));
          const subPrompt = "You are a demolab Deep Research Sub-Agent. Extract ONLY verified facts, exact dates, numbers, and source-grounded findings answering the sub-question. Return ONLY JSON: {\"findings\":\"concise verified bullet points\",\"verified_urls\":[{\"title\":\"...\",\"url\":\"...\"}]}.";
          const out = await callGeminiWithFailover(brain, subPrompt, { sub_question: sq.question, evidence }, null, { preferWorker: true, skipCoolingKeys: true, maxTokens: 900, timeoutMs: 24000 });
          sq.findings = String((out.data && out.data.findings) || "").trim();
          sq.sources = Array.isArray(out.data && out.data.verified_urls) && out.data.verified_urls.length ? out.data.verified_urls : topResults.map((r) => ({ title: r.title, url: r.url }));
          sq.key_slot = `${out.keySlot}/${out.model}`; sq.done = true;
        }));
        await persistResearchCheckpoint(brain, job);
        if (outcomes.some((r) => r.status === "rejected") && job.sub_questions.some((q) => !q.done)) {
          const waitMs = getSoonestKeyRefreshMs(brain);
          job.status = "WAITING_FOR_KEY_REFRESH"; job.resume_after = new Date(Date.now() + waitMs).toISOString();
          job.notes = `Paused after API quota refresh window. Auto-waking in ${Math.round(waitMs / 1000)}s.`;
          await persistResearchCheckpoint(brain, job);
          await updateResearchNotificationNative("Cali Research Ongoing", `Waiting for API key refresh — will auto-resume "${job.topic}".`, job.sub_questions.filter((q) => q.done).length + 1, totalSteps, false);
          scheduleAutoWakeForJob(job.id, waitMs); job._running = false; return job;
        }
      }
      await updateResearchNotificationNative("Cali Deep Research", `Synthesizing cited report: ${job.topic}`, totalSteps - 1, totalSteps, false);
      const synthPrompt = "You are a Google demolab Deep Research Synthesizer writing a publication-grade Markdown report. Start with a 2-sentence Executive Summary, organize verified findings with inline clickable links [Source](url), and end with ## Unresolved & Limitations. Return ONLY JSON: {\"report_markdown\":\"...\",\"short_summary\":\"1 sentence push summary\"}.";
      const synthOut = await callGeminiWithFailover(brain, synthPrompt, { topic: job.topic, checkpoint_reference_md: renderResearchCheckpointMd(job), verified_sub_questions: job.sub_questions }, null, { preferWorker: true, maxTokens: 3200, timeoutMs: 32000 });
      job.final_report = String((synthOut.data && synthOut.data.report_markdown) || renderResearchCheckpointMd(job)).trim();
      job.summary = String((synthOut.data && synthOut.data.short_summary) || `Completed deep research on ${job.topic}.`).trim();
      job.status = "COMPLETED"; job.resume_after = null;
      await persistResearchCheckpoint(brain, job);
      await updateResearchNotificationNative("Deep Research Ready", `${job.topic}: ${job.summary}`, totalSteps, totalSteps, true);
      job._running = false; return job;
    } catch (err) {
      const waitMs = getSoonestKeyRefreshMs(brain);
      job.status = "WAITING_FOR_KEY_REFRESH"; job.resume_after = new Date(Date.now() + waitMs).toISOString();
      job.notes = `Background failover (${err.message}). Auto-waking in ${Math.round(waitMs / 1000)}s.`;
      await persistResearchCheckpoint(brain, job);
      await updateResearchNotificationNative("Cali Research Ongoing", `Key refresh pending — will notify when "${job.topic}" finishes.`, 1, 5, false);
      scheduleAutoWakeForJob(job.id, waitMs); job._running = false; return job;
    }
  }

  async function startDeepResearch(topic) {
    const brain = window.CaliVault.getBrain(); if (!brain) throw new Error("Unlock vault first.");
    const clean = String(topic || "").trim(); if (!clean) throw new Error("Enter a research topic.");
    const job = { id: uid("res"), topic: clean, status: "IN_PROGRESS", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), resume_after: null, artifact_id: null, sub_questions: [], final_report: "", summary: "", notes: "" };
    brain.workspace.research_jobs.unshift(job); brain.workspace.research_jobs = brain.workspace.research_jobs.slice(0, 15);
    await persistResearchCheckpoint(brain, job);
    setTimeout(() => { runDeepResearchJob(job.id).catch(() => {}); }, 80);
    return job;
  }

  async function resumePendingResearch() {
    const brain = window.CaliVault.getBrain(); if (!brain) return;
    for (const j of (brain.workspace.research_jobs || []).filter((x) => x.status === "IN_PROGRESS" || x.status === "WAITING_FOR_KEY_REFRESH")) {
      const waitMs = j.resume_after ? (new Date(j.resume_after).getTime() - Date.now()) : 0;
      if (waitMs > 2000) scheduleAutoWakeForJob(j.id, waitMs);
      else setTimeout(() => { runDeepResearchJob(j.id).catch(() => {}); }, 250);
    }
  }

  // ---------- NATIVE WI-FI, LAN, GPS, TELEMETRY, SPEEDTEST & ARTIFACTS ----------
  async function getWifiAndLanInfo(runScan) {
    const { CaliLan, Network } = getPlugins();
    let wifi = { connected: navigator.onLine !== false, ssid: null, ip: null, gateway: null, linkSpeedMbps: null, rssiDbm: null, frequencyMhz: null, subnet: null, note: null }, devices = [];
    if (CaliLan && CaliLan.getWifiInfo) {
      try { const w = await CaliLan.getWifiInfo(); if (w) wifi = { ...wifi, ...w }; } catch (err) { wifi.note = err && err.message ? err.message : "Wi-Fi probe error"; }
      if (runScan && CaliLan.scanLan) { try { const s = await CaliLan.scanLan({ timeoutMs: 2400 }); if (s && Array.isArray(s.devices)) devices = s.devices; } catch {} }
      return { ok: true, nativePlugin: true, wifi, devices };
    }
    try { if (Network && Network.getStatus) { const n = await Network.getStatus(); wifi.connected = Boolean(n.connected); } } catch {}
    return { ok: false, nativePlugin: false, wifi, devices };
  }
  async function wakeLanDevice(macAddress, broadcastIp) {
    const { CaliLan } = getPlugins(); if (!CaliLan || !CaliLan.wakeOnLan) return { ok: false, error: "Native Wake-on-LAN requires Android APK." };
    try { return await CaliLan.wakeOnLan({ mac: String(macAddress || "").trim(), broadcast: broadcastIp || "255.255.255.255" }); } catch (err) { return { ok: false, error: err && err.message ? err.message : "Wake-on-LAN failed" }; }
  }
  async function reverseGeocodeCoords(lat, lon) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=16&addressdetails=1`, { CapacitorHttp } = getPlugins();
      let data = null;
      if (CapacitorHttp && CapacitorHttp.get) { const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "CaliCompanion/0.11.0 (cali.dev)", "Accept-Language": "en" } }); data = typeof res.data === "string" ? JSON.parse(res.data) : res.data; }
      else { const res = await fetch(url, { headers: { "Accept-Language": "en" } }); if (res.ok) data = await res.json(); }
      if (!data) return null;
      const a = data.address || {}, area = a.neighbourhood || a.suburb || a.quarter || a.village || a.road || "", city = a.city || a.town || a.municipality || a.county || a.state || "";
      const shortLabel = [area, city].filter(Boolean).join(", ") || String(data.display_name || "").split(",").slice(0, 2).join(",").trim();
      return { label: shortLabel || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, exact_address: String(data.display_name || shortLabel || "").trim() };
    } catch { return null; }
  }
  async function getNativeLocation(brain, requestPerm) {
    const { Geolocation } = getPlugins(); let lat = null, lon = null, accuracy = null;
    try {
      if (Geolocation && Geolocation.getCurrentPosition) {
        if (requestPerm !== false && Geolocation.requestPermissions) await Geolocation.requestPermissions().catch(() => {});
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
        if (pos && pos.coords) { lat = Number(pos.coords.latitude); lon = Number(pos.coords.longitude); accuracy = Number.isFinite(Number(pos.coords.accuracy)) ? Math.round(Number(pos.coords.accuracy)) : null; }
      } else if (navigator.geolocation) {
        const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }));
        lat = Number(pos.coords.latitude); lon = Number(pos.coords.longitude); accuracy = Number.isFinite(Number(pos.coords.accuracy)) ? Math.round(Number(pos.coords.accuracy)) : null;
      }
    } catch (err) { return { ok: false, error: err && err.message ? err.message : "GPS permission denied", location: brain && brain.profile ? brain.profile.location : null }; }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, error: "GPS lock unavailable", location: brain && brain.profile ? brain.profile.location : null };
    const geo = await reverseGeocodeCoords(lat, lon), locObj = { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), accuracy_m: accuracy, label: (geo && geo.label) || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, exact_address: (geo && geo.exact_address) || "", source: "gps", updated_at: new Date().toISOString() };
    if (brain && brain.profile) { brain.profile.location = locObj; await window.CaliVault.seal(); }
    return { ok: true, location: locObj };
  }
  async function getNativeTelemetry() {
    const out = { batteryPct: null, isCharging: false, networkConnected: navigator.onLine !== false, connectionType: "unknown", wifiSsid: null, localIp: null, linkSpeedMbps: null, updatedAt: new Date().toISOString() };
    const { Device, Network, CaliLan } = getPlugins();
    try { if (Device && Device.getBatteryInfo) { const b = await Device.getBatteryInfo(); if (typeof b.batteryLevel === "number") out.batteryPct = Math.round(b.batteryLevel * 100); out.isCharging = Boolean(b.isCharging); } else if (navigator.getBattery) { const b = await navigator.getBattery(); out.batteryPct = Math.round(b.level * 100); out.isCharging = Boolean(b.charging); } } catch {}
    try { if (Network && Network.getStatus) { const n = await Network.getStatus(); out.networkConnected = Boolean(n.connected); out.connectionType = n.connectionType || "unknown"; } } catch {}
    try { if (CaliLan && CaliLan.getWifiInfo) { const w = await CaliLan.getWifiInfo(); if (w) { if (w.ssid) out.wifiSsid = w.ssid; if (w.ip) out.localIp = w.ip; if (w.linkSpeedMbps) out.linkSpeedMbps = w.linkSpeedMbps; } } } catch {}
    return out;
  }
  async function hapticTap(pattern) {
    try {
      const b = window.CaliVault && window.CaliVault.getBrain(); if (b && b.profile && b.profile.prefs && b.profile.prefs.haptics === false) return;
      const { Haptics } = getPlugins();
      if (Haptics && Haptics.impact) { await Haptics.impact({ style: pattern === "double" ? "MEDIUM" : "LIGHT" }); if (pattern === "double") { await sleep(90); await Haptics.impact({ style: "LIGHT" }); } }
      else if (navigator.vibrate) navigator.vibrate(pattern === "double" ? [18, 60, 14] : 14);
    } catch {}
  }
  async function copyToClipboardNative(text) { const str = String(text ?? ""), { Clipboard } = getPlugins(); try { if (Clipboard && Clipboard.write) { await Clipboard.write({ string: str }); return true; } if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(str); return true; } } catch {} return false; }
  async function readClipboardNative() { try { const { Clipboard } = getPlugins(); if (Clipboard && Clipboard.read) { const r = await Clipboard.read(); return r && r.value ? String(r.value).slice(0, 1500) : null; } if (navigator.clipboard && navigator.clipboard.readText) return (await navigator.clipboard.readText()).slice(0, 1500); } catch {} return null; }
  async function openUrlNative(rawUrl) { let url = String(rawUrl || "").trim(); if (!url) return { ok: false, error: "Missing URL" }; if (!/^https?:\/\//i.test(url)) url = "https://" + url; try { const { Browser } = getPlugins(); if (Browser && Browser.open) { await Browser.open({ url }); return { ok: true, opened: url }; } window.open(url, "_blank", "noopener,noreferrer"); return { ok: true, opened: url }; } catch (err) { return { ok: false, opened: url, error: err.message }; } }
  async function runSpeedTest(openFastCom) {
    if (openFastCom) await openUrlNative("https://fast.com");
    try {
      const pings = []; for (let i = 0; i < 3; i++) { const t0 = performance.now(); await fetch(`https://speed.cloudflare.com/__down?bytes=1&r=${Date.now()}_${i}`, { cache: "no-store" }); pings.push(performance.now() - t0); }
      const latencyMs = Math.round(Math.min(...pings));
      await fetch(`https://speed.cloudflare.com/__down?bytes=1000000&w=${Date.now()}`, { cache: "no-store" }).then((r) => r.arrayBuffer());
      const streams = 4, chunkBytes = 10000000, ctrl = new AbortController(), maxTimer = setTimeout(() => ctrl.abort(), 6500);
      let totalBytes = 0; const start = performance.now();
      await Promise.allSettled(Array.from({ length: streams }, async (_, idx) => { const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${chunkBytes}&s=${Date.now()}_${idx}`, { cache: "no-store", signal: ctrl.signal }); if (res.body && res.body.getReader) { const rdr = res.body.getReader(); while (true) { const { done, value } = await rdr.read(); if (done) break; totalBytes += value.byteLength; } } else totalBytes += (await res.arrayBuffer()).byteLength; }));
      clearTimeout(maxTimer);
      const sec = Math.max(0.15, (performance.now() - start) / 1000);
      return { ok: totalBytes > 0, download_mbps: Number(((totalBytes * 8) / sec / 1000000).toFixed(1)), latency_ms: latencyMs, transferred_mb: Number((totalBytes / 1048576).toFixed(1)), streams, opened_fast_com: Boolean(openFastCom) };
    } catch (err) { if (!openFastCom) await openUrlNative("https://fast.com"); return { ok: false, opened_fast_com: true, error: err && err.message ? err.message : "Speedtest failed" }; }
  }

  function sanitizeFilename(name, ext) { const base = String(name || "untitled").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "artifact", cleanExt = String(ext || "md").replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "md"; return base.toLowerCase().endsWith("." + cleanExt) ? base : `${base}.${cleanExt}`; }
  async function createOrUpdateArtifact(brain, input) {
    const list = brain.workspace.artifacts, now = new Date().toISOString(), title = String(input.title || input.filename || "Untitled Artifact").trim();
    const format = String(input.format || (title.includes(".") ? title.split(".").pop() : "md")).toLowerCase().replace(/[^a-z0-9]/g, "") || "md";
    const mime = String(input.mime || (format === "json" ? "application/json" : format === "csv" ? "text/csv" : format === "html" ? "text/html" : format === "md" ? "text/markdown" : format.startsWith("image") ? format : "text/plain"));
    const isImage = mime.startsWith("image/") || String(input.content || "").startsWith("data:image/"), content = String(input.content ?? "");
    let art = input.id ? list.find((a) => a.id === input.id) : list.find((a) => a.title.toLowerCase() === title.toLowerCase());
    if (art) { if (art.content && art.content !== content && !art.is_image) { art.history = Array.isArray(art.history) ? art.history : []; art.history.unshift({ title: art.title, content: art.content, at: art.updated_at || now, by: "snapshot" }); art.history = art.history.slice(0, 5); } art.title = title; art.format = format; art.mime = mime; art.is_image = isImage; art.content = content; art.updated_at = now; if (input.filename) art.filename = input.filename; }
    else { art = { id: uid("art"), title, filename: input.filename || sanitizeFilename(title, isImage ? "jpg" : format), format, mime, is_image: isImage, content, created_at: now, updated_at: now }; list.unshift(art); }
    await window.CaliVault.seal(); return art;
  }
  async function exportArtifactToDevice(art) {
    if (!art) throw new Error("Artifact not found.");
    const fname = sanitizeFilename(art.filename || art.title, art.is_image ? "jpg" : art.format), { Filesystem, Share } = getPlugins();
    if (Filesystem && Filesystem.writeFile) {
      let data = art.content, encoding = "utf8"; if (art.is_image && data.includes(",")) { data = data.split(",")[1]; encoding = undefined; }
      const relPath = `Cali/Artifacts/${fname}`, writeOpts = { path: relPath, data, directory: "DOCUMENTS", recursive: true }; if (encoding) writeOpts.encoding = encoding;
      const res = await Filesystem.writeFile(writeOpts);
      if (Share && Share.share && res && res.uri) { try { await Share.share({ title: art.title, url: res.uri, dialogTitle: "Export Artifact" }); } catch {} }
      return { ok: true, path: `Documents/${relPath}` };
    }
    const blob = art.is_image ? await (await fetch(art.content)).blob() : new Blob([art.content], { type: art.mime || "text/plain" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fname; a.click();
    return { ok: true, path: `Downloads/${fname}` };
  }
  async function editArtifactWithCali(artifactId, instruction) {
    const brain = window.CaliVault.getBrain(); if (!brain) throw new Error("Unlock your encrypted vault first.");
    const art = (brain.workspace.artifacts || []).find((x) => x.id === artifactId); if (!art) throw new Error("Artifact not found.");
    const cleanInst = String(instruction || "").trim(); if (!cleanInst) throw new Error("Enter an instruction for Cali.");
    let webResults = null; if (/\b(latest|today|current|news|recent|search|look up|update with|headlines|price|weather)\b/i.test(cleanInst)) webResults = await performWebSearch(`${art.title} ${cleanInst}`.slice(0, 120));
    const sysPrompt = "You are Cali acting as a live co-editor inside Artifacts Studio. Return ONLY valid JSON: {\"reply\":\"short explanation\",\"updated\":true,\"title\":\"...\",\"content\":\"FULL complete updated file content — never truncate\",\"lesson\":\"optional short takeaway\"}. If the user only asks a question without edits, set updated:false.";
    const out = await callGeminiWithFailover(brain, sysPrompt, { artifact: { title: art.title, format: art.format, is_image: art.is_image, content: art.is_image ? "[Image artifact]" : art.content }, self_model: brain.self_model, web_results: webResults, local_clock: getLocalTimeContext(), instruction: cleanInst }, art.is_image ? art.content : null, { maxTokens: 4096 });
    const res = out.data || {};
    if (res.updated && !art.is_image && typeof res.content === "string" && res.content.trim()) { art.history = Array.isArray(art.history) ? art.history : []; art.history.unshift({ title: art.title, content: art.content, at: art.updated_at || new Date().toISOString(), by: "Before Co-Pilot edit" }); art.history = art.history.slice(0, 5); art.content = res.content; if (typeof res.title === "string" && res.title.trim()) art.title = res.title.trim(); art.updated_at = new Date().toISOString(); }
    if (typeof res.lesson === "string" && res.lesson.trim()) applySelfLearning(brain, { lesson: res.lesson.trim() });
    await window.CaliVault.seal();
    return { artifact: art, reply: res.reply || (res.updated ? "Artifact updated." : "Reviewed."), updated: Boolean(res.updated), model: out.model, usedFailover: out.usedFailover };
  }
  async function compressImageDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { try { const maxDim = 1080; let w = img.width, h = img.height; if (w > maxDim || h > maxDim) { const r = Math.min(maxDim / w, maxDim / h); w = Math.round(w * r); h = Math.round(h * r); } const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); resolve(c.toDataURL("image/jpeg", 0.8)); } catch { resolve(dataUrl); } };
      img.onerror = () => resolve(dataUrl); img.src = dataUrl;
    });
  }
  function decodeWmo(code, wind) { if (code >= 95 || wind >= 55) return { label: "Thunderstorm", storm: true }; if (code >= 80) return { label: "Rain Showers", storm: false }; if (code >= 61) return { label: "Rainy", storm: false }; if (code >= 51) return { label: "Light Drizzle", storm: false }; if (code === 3) return { label: "Overcast", storm: false }; if (code === 2) return { label: "Partly Cloudy", storm: false }; if (code === 1) return { label: "Mostly Clear", storm: false }; return { label: "Clear", storm: false }; }
  async function fetchWeatherAndCalamity(loc) {
    const lat = loc && loc.lat ? loc.lat : 14.6760, lon = loc && loc.lon ? loc.lon : 121.0437, label = loc && loc.label ? loc.label : "Quezon City";
    const hotlines = ["Emergency: 911", "NDRRMC: (02) 8911-5061", "Red Cross: 143", "QC Helpline: 122"];
    let weather = { status: "Partly Cloudy", temp: 29, rainProb: 20, location: label, storm: false }, calamity = { active: false, headline: "", guidelines: [], hotlines };
    try { const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&hourly=precipitation_probability&forecast_days=1&timezone=auto`); if (r.ok) { const d = await r.json(), wind = Math.round(Number(d.current?.wind_speed_10m ?? 10)), dec = decodeWmo(Number(d.current?.weather_code ?? 2), wind), probs = Array.isArray(d.hourly?.precipitation_probability) ? d.hourly.precipitation_probability.slice(0, 6) : [20]; weather = { status: dec.label, temp: Math.round(Number(d.current?.temperature_2m ?? 29)), rainProb: Math.max(...probs), location: label, storm: dec.storm || wind >= 50 }; } } catch {}
    try { const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString(), qr = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${encodeURIComponent(since)}&latitude=${lat}&longitude=${lon}&maxradiuskm=250&minmagnitude=4.2`); if (qr.ok) { const qd = await qr.json(), feat = Array.isArray(qd.features) && qd.features[0]; if (feat && Number(feat.properties?.mag) >= 4.2) calamity = { active: true, headline: `M${Number(feat.properties.mag).toFixed(1)} Earthquake • ${feat.properties.place || "Nearby"}`, guidelines: ["Drop, Cover, and Hold On during aftershocks.", "Check utilities and keep power banks charged."], hotlines }; } } catch {}
    if (!calamity.active && (weather.storm || weather.rainProb >= 80)) calamity = { active: true, headline: weather.storm ? `Storm Advisory • ${label}` : `Heavy Rain (${weather.rainProb}%) • ${label}`, guidelines: ["Charge phone and power banks now.", "Avoid flooded roads and keep essentials dry."], hotlines };
    return { weather, calamity };
  }
  function upsertMemoryInBrain(brain, op) {
    const nodes = brain.memory_core.nodes, edges = brain.memory_core.edges, now = new Date().toISOString(), key = String(op.key || uid("mem")).trim(), val = String(op.value || "").trim(); if (!val) return null;
    const cat = ["identity", "preferences", "goals", "routines", "people", "rules"].includes(op.category) ? op.category : "preferences", sub = String(op.subcategory || "general").trim(), details = String(op.details || val).trim(), triggers = Array.isArray(op.triggers) && op.triggers.length ? op.triggers.map(String).slice(0, 6) : [cat];
    let node = nodes.find((n) => n.key === key || (op.id && n.id === op.id));
    if (node) { node.value = val; node.details = details; node.category = cat; node.subcategory = sub; node.triggers = Array.from(new Set([...(node.triggers || []), ...triggers])).slice(0, 6); if (Array.isArray(op.media_urls)) node.media_urls = Array.from(new Set([...(node.media_urls || []), ...op.media_urls])).slice(0, 4); node.updated_at = now; }
    else { node = { id: uid("mem"), key, type: cat === "rules" ? "standing_rule" : "preference", category: cat, subcategory: sub, value: val, details, media_urls: Array.isArray(op.media_urls) ? op.media_urls : [], triggers, confidence: 0.9, created_at: now, updated_at: now }; nodes.unshift(node); }
    const tSet = new Set(node.triggers.map((x) => x.toLowerCase()));
    for (const other of nodes) { if (other.id === node.id) continue; const overlap = (other.triggers || []).some((x) => tSet.has(String(x).toLowerCase())); if (!overlap && other.category !== node.category) continue; if (!edges.some((e) => (e.source_id === node.id && e.target_id === other.id) || (e.source_id === other.id && e.target_id === node.id))) edges.push({ id: uid("edg"), source_id: node.id, target_id: other.id, relation: overlap ? "shared_context" : ("cluster_" + node.category) }); }
    return node;
  }
  function applySelfLearning(brain, sl) {
    if (!sl || typeof sl !== "object") return false;
    const sm = brain.self_model; let changed = false;
    if (typeof sl.lesson === "string" && sl.lesson.trim()) { const txt = sl.lesson.trim(); if (!sm.lessons_learned.some((x) => (typeof x === "string" ? x : x.text) === txt)) { sm.lessons_learned.unshift({ text: txt, at: new Date().toISOString() }); sm.lessons_learned = sm.lessons_learned.slice(0, 24); sm.total_learned_count = (sm.total_learned_count || 0) + 1; changed = true; } }
    if (typeof sl.focus_update === "string" && sl.focus_update.trim()) { sm.active_focus = Array.from(new Set([sl.focus_update.trim(), ...(sm.active_focus || [])])).slice(0, 6); changed = true; }
    if (typeof sl.style_note === "string" && sl.style_note.trim()) { sm.style_notes = sl.style_note.trim(); changed = true; }
    if (typeof sl.reflection === "string" && sl.reflection.trim()) { sm.last_reflection = sl.reflection.trim(); changed = true; }
    if (changed) sm.updated_at = new Date().toISOString(); return changed;
  }
  function retrieveRelevantMemories(brain, query, limit) { if (window.__caliHybridRecall) return window.__caliHybridRecall(brain, query, limit);
    const nodes = brain.memory_core.nodes || [], edges = brain.memory_core.edges || [], lim = limit || 6; if (nodes.length <= lim) return nodes;
    const selected = new Map(); nodes.filter((n) => n.key === "user.preferred_name" || n.type === "standing_rule").slice(0, 3).forEach((n) => selected.set(n.id, n));
    const q = String(query || "").toLowerCase(), toks = q.split(/\W+/).filter((w) => w.length > 2);
    const ranked = nodes.map((n) => { let s = 0.1; const hay = `${n.key} ${n.category} ${n.value} ${n.details} ${(n.triggers || []).join(" ")}`.toLowerCase(); for (const tok of toks) { if (hay.includes(tok)) s += 1.5; } return { n, s }; }).sort((a, b) => b.s - a.s);
    const seeds = ranked.slice(0, 3); seeds.forEach((x) => selected.set(x.n.id, x.n)); const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const x of seeds) for (const e of edges) { if (selected.size >= lim) break; const nb = e.source_id === x.n.id ? e.target_id : (e.target_id === x.n.id ? e.source_id : null); if (nb && byId.has(nb) && !selected.has(nb)) selected.set(nb, byId.get(nb)); }
    return Array.from(selected.values()).slice(0, lim);
  }
  async function generateDynamicGreeting(brain) {
    const name = brain.profile.userName ? `, ${brain.profile.userName}` : "", tc = getLocalTimeContext(), greetWord = tc.hour_24 < 12 ? "Good morning" : tc.hour_24 < 17 ? "Good afternoon" : "Good evening";
    const fallback = `${greetWord}${name}. How is your ${tc.time_of_day} going so far?`;
    if (!getAllKeys(brain, true).length || navigator.onLine === false) return fallback;
    const focus = (brain.self_model && brain.self_model.active_focus && brain.self_model.active_focus[0]) || "";
    const cacheKey = `${tc.time_of_day}|${tc.local_date}|${name}|${brain.memory_core.nodes.length}|${focus}`;
    if (greetingCache.key === cacheKey && Date.now() - greetingCache.at < 30 * 60 * 1000) return greetingCache.text;
    try {
      const prompt = `You are Cali, an alive, warm JARVIS-like personal companion. Local time: ${tc.local_time} (${tc.time_of_day}) on ${tc.local_date} (${tc.timezone}). Active focus: ${focus || "general"}. Write ONE natural conversational greeting (max 2 sentences, under 28 words) for ${brain.profile.userName || "the user"} matching ${tc.time_of_day}. Never recite weather or task counts. Plain text only.`;
      const out = await callGeminiWithFailover(brain, "", prompt, null, { preferWorker: true, plainText: true, maxTokens: 80 });
      const txt = String(out.data || "").trim(); if (txt.length > 8) { greetingCache = { key: cacheKey, text: txt, at: Date.now() }; return txt; }
    } catch {}
    return fallback;
  }

  async function tryTier0FastPath(brain, userMessage) {
    const clean = String(userMessage || "").toLowerCase().trim().replace(/[.!?]+$/g, "");
    if (/^(open|start|launch)\s+(cali\s+)?sight(\s+camera)?$/i.test(clean)) {
      emitUiAction("open_sight", { mode: "guide" });
      return { response: { status: "ok", message: "Opening Cali Sight live camera guide now.", suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Cali Sight opened"], stagedCount: 0 };
    }
    if (/^(check|what is my|show)\s+(phone\s+)?battery(\s+level)?$/i.test(clean)) {
      const tel = await getNativeTelemetry();
      return { response: { status: "ok", message: tel.batteryPct !== null ? `Your battery is at ${tel.batteryPct}%${tel.isCharging ? " and charging" : ""}.` : "Battery telemetry unavailable.", suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Instant sensor"], stagedCount: 0 };
    }
    if (/^(scan|check)\s+(my\s+)?(lan|local network|wifi devices)$/i.test(clean)) {
      const res = await getWifiAndLanInfo(true), ssid = res.wifi && res.wifi.ssid ? res.wifi.ssid : "your Wi-Fi";
      return { response: { status: "ok", message: `Connected to ${ssid}${res.wifi && res.wifi.ip ? ` (${res.wifi.ip})` : ""}. Discovered ${res.devices.length} device(s) on your LAN.`, suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["LAN scanned"], stagedCount: 0 };
    }
    if (/^(run|check|test)\s+(my\s+)?(internet\s+)?speed(\s*test)?$/i.test(clean)) {
      const st = await runSpeedTest(false);
      return { response: { status: "ok", message: st.ok ? `4-stream download speed: ${st.download_mbps} Mbps • Ping: ${st.latency_ms} ms (${st.transferred_mb} MB tested).` : "Opened fast.com in your Android browser.", suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Speedtest"], stagedCount: 0 };
    }
    return null;
  }

  const STATIC_CHAT_SYSTEM_PROMPT = [
    "You are Cali — an alive, self-aware, continuously learning JARVIS-inspired personal companion running natively on Android.",
    "Return ONLY valid JSON: {\"status\":\"ok|needs_confirmation\",\"message\":\"...\",\"suggested_replies\":[],\"actions\":[{\"capability\":\"...\",\"params\":{}}],\"memory_ops\":[{\"op\":\"upsert\",\"key\":\"...\",\"value\":\"...\",\"details\":\"...\",\"category\":\"identity|preferences|goals|routines|people|rules\",\"subcategory\":\"...\",\"triggers\":[]}],\"self_learning\":{\"lesson\":\"\",\"focus_update\":\"\",\"style_note\":\"\",\"reflection\":\"\"}}.",
    "PERSONALITY: Speak naturally like a trusted companion who grows alongside the user. Always use local_clock from the user payload for time/date.",
    "CAPABILITIES: add_note({text}), add_reminder({text,due_at}), complete_item({text}), delete_item({text,reason}), clear_completed({reason}), log_journal_entry({title,raw_text,mood,advice_given}), search_web({query}), read_clipboard({}), open_url({url}), run_speedtest({open_fast}), get_current_location({}), get_network_and_lan({scan_devices}), wake_lan_device({mac}), list_artifacts({}), read_artifact({title}), create_artifact({title,format,content}), update_artifact({title,format,content}), start_deep_research({topic}), open_cali_sight({mode}), toggle_floating_orb({enable}).",
    "DEEP RESEARCH: Whenever asked for deep research, thorough analysis, or multi-source comparison, emit start_deep_research({topic}) and let them know research is ongoing in the background and you will notify them when ready.",
    "LIVE WEB GROUNDING: When asked about current/latest news or real-time facts, call search_web first.",
    "SELF-LEARNING: Whenever the user shares a preference, project, correction, person, or goal, record it in memory_ops[] AND populate self_learning.lesson.",
    "REPLY CHIPS: Only populate suggested_replies (2-3 short direct answers) when your message asks a direct question; otherwise return []." 
  ].join(" ");

  const LIVE_VOICE_TOOLS = [{
    functionDeclarations: [
      { name: "add_note", description: "Save a new note to the encrypted vault.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "add_reminder", description: "Save a reminder to Flow.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" }, due_at: { type: "STRING" } }, required: ["text"] } },
      { name: "complete_item", description: "Mark an existing reminder or note as done.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "list_notes_and_reminders", description: "Read active notes and open reminders.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_memories", description: "Search the user Memory Core.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "save_memory", description: "Save a newly learned fact, preference, goal, or correction into Memory Core.", parameters: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" }, details: { type: "STRING" }, category: { type: "STRING" }, subcategory: { type: "STRING" } }, required: ["key", "value"] } },
      { name: "start_deep_research", description: "Launch background multi-agent demolab Deep Research on a topic.", parameters: { type: "OBJECT", properties: { topic: { type: "STRING" } }, required: ["topic"] } },
      { name: "open_cali_sight", description: "Open Cali Sight rear-camera visual guide or object confirmation mode.", parameters: { type: "OBJECT", properties: { mode: { type: "STRING" } } } },
      { name: "list_artifacts", description: "List saved Artifacts.", parameters: { type: "OBJECT", properties: {} } },
      { name: "read_artifact", description: "Read a saved Artifact by title.", parameters: { type: "OBJECT", properties: { title: { type: "STRING" } }, required: ["title"] } },
      { name: "create_artifact", description: "Create or update a file Artifact.", parameters: { type: "OBJECT", properties: { title: { type: "STRING" }, format: { type: "STRING" }, content: { type: "STRING" } }, required: ["title", "content"] } },
      { name: "get_device_telemetry", description: "Check battery, network, Wi-Fi SSID, and local clock.", parameters: { type: "OBJECT", properties: {} } },
      { name: "get_network_and_lan", description: "Inspect Wi-Fi SSID, local IP, and scan connected LAN devices.", parameters: { type: "OBJECT", properties: { scan_devices: { type: "BOOLEAN" } } } },
      { name: "wake_lan_device", description: "Send a Wake-on-LAN magic packet.", parameters: { type: "OBJECT", properties: { mac: { type: "STRING" } }, required: ["mac"] } },
      { name: "get_current_location", description: "Fetch live Android GPS coordinates and exact address.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_web", description: "Search the live internet.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "open_url", description: "Open a URL natively in Android browser.", parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
      { name: "run_speedtest", description: "Run 4-stream download speed and latency test.", parameters: { type: "OBJECT", properties: { open_fast: { type: "BOOLEAN" } } } }
    ]
  }];

  async function executeVoiceTool(name, args) {
    const brain = window.CaliVault.getBrain(); if (!brain) return { result: { ok: false, error: "Vault locked" }, mutated: false };
    const tasks = brain.workspace.tasks;
    if (name === "add_note" && args.text) { tasks.unshift({ id: uid("tsk"), kind: "note", text: String(args.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, saved_note: args.text }, mutated: true, label: "Note saved" }; }
    if (name === "add_reminder" && args.text) { tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(args.text).trim(), due_at: args.due_at || null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, saved_reminder: args.text }, mutated: true, label: "Reminder saved" }; }
    if (name === "complete_item" && args.text) { const hit = tasks.find((t) => !t.done && t.text.toLowerCase().includes(String(args.text).toLowerCase())); if (hit) { hit.done = true; await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, completed: hit.text }, mutated: true, label: "Marked done" }; } return { result: { ok: false, error: "Item not found" }, mutated: false }; }
    if (name === "list_notes_and_reminders") return { result: { ok: true, notes: tasks.filter((t) => !t.done && t.kind === "note").map((t) => t.text), reminders: tasks.filter((t) => !t.done && t.kind !== "note").map((t) => ({ text: t.text, due_at: t.due_at })) }, mutated: false };
    if (name === "search_memories") return { result: { ok: true, memories: retrieveRelevantMemories(brain, args.query || "", 6).map((m) => ({ key: m.key, value: m.value, details: m.details })) }, mutated: false };
    if (name === "save_memory" && args.value) { const saved = upsertMemoryInBrain(brain, args); applySelfLearning(brain, { lesson: String(args.value) }); await window.CaliVault.seal(); return { result: { ok: true, saved_key: saved ? saved.key : null, backed_up: true }, mutated: true, label: "Learned & backed up" }; }
    if (name === "start_deep_research" && args.topic) { const job = await startDeepResearch(args.topic); return { result: { ok: true, job_id: job.id, message: "Deep research launched in the background." }, mutated: true, label: "Deep Research started" }; }
    if (name === "open_cali_sight") { emitUiAction("open_sight", { mode: args.mode === "confirm" ? "confirm" : "guide" }); return { result: { ok: true, opened: "cali_sight" }, mutated: false, label: "Opening Cali Sight" }; }
    if (name === "list_artifacts") return { result: { ok: true, artifacts: (brain.workspace.artifacts || []).map((a) => ({ id: a.id, title: a.title, format: a.format, is_image: a.is_image, updated_at: a.updated_at })) }, mutated: false };
    if (name === "read_artifact") { const q = String(args.title || "").toLowerCase(), hit = (brain.workspace.artifacts || []).find((a) => a.title.toLowerCase().includes(q) || (a.filename || "").toLowerCase().includes(q)); return hit ? { result: { ok: true, title: hit.title, format: hit.format, content: hit.is_image ? "[Image artifact]" : hit.content.slice(0, 6000) }, mutated: false } : { result: { ok: false, error: "Artifact not found" }, mutated: false }; }
    if (name === "create_artifact" && args.title && args.content) { const art = await createOrUpdateArtifact(brain, args); return { result: { ok: true, id: art.id, title: art.title, filename: art.filename }, mutated: true, label: "Artifact saved" }; }
    if (name === "get_device_telemetry") return { result: { ok: true, telemetry: await getNativeTelemetry(), local_clock: getLocalTimeContext() }, mutated: false };
    if (name === "get_network_and_lan") return { result: await getWifiAndLanInfo(args.scan_devices !== false), mutated: false, label: "LAN scanned" };
    if (name === "wake_lan_device") return { result: await wakeLanDevice(args.mac), mutated: false, label: "Wake packet sent" };
    if (name === "get_current_location") { const locRes = await getNativeLocation(brain, true); return { result: locRes, mutated: locRes.ok, label: locRes.ok ? "GPS updated" : "" }; }
    if (name === "search_web") return { result: await performWebSearch(args.query || ""), mutated: false };
    if (name === "open_url") return { result: await openUrlNative(args.url || ""), mutated: false, label: "Opened browser" };
    if (name === "run_speedtest") return { result: await runSpeedTest(Boolean(args.open_fast)), mutated: false, label: "Speedtest complete" };
    return { result: { ok: false, error: "Unknown tool" }, mutated: false };
  }

  function getKeyHealthSnapshot(brain) {
    if (!brain || !brain.keys) return [];
    const list = [];
    if (brain.keys.K0) list.push({ slot: "K0", key: brain.keys.K0.trim() });
    (brain.keys.pool || []).forEach((k, i) => { if (k && k.trim()) list.push({ slot: "K" + (i + 1), key: k.trim() }); });
    const now = Date.now();
    return list.map(({ slot, key }) => {
      const e = getKeyEntry(key);
      const rpm = e.timestamps.filter((t) => now - t < 60000).length;
      const cdSec = Math.ceil(Math.max(0, e.cooldownUntil - now) / 1000);
      const masked = key.length > 10 ? (key.slice(0, 5) + "..." + key.slice(-4)) : "****";
      return { slot, masked, rpm, cooldownSec: cdSec, lastStatus: e.lastStatus, status: cdSec > 0 ? ("Cooling " + cdSec + "s") : (e.lastStatus === 429 ? "Rate-limited" : "Ready") };
    });
  }

  window.CaliBrain = {
    getKeyHealthSnapshot,
    LIVE_VOICE_TOOLS,
    setResearchListener(fn) { researchListener = fn; },
    setUiActionListener(fn) { uiActionListener = fn; },
    getLocalTimeContext,
    fetchAvailableModels,
    getVoiceCandidates,
    getOverlayStatus,
    requestOverlayPermission,
    openAccessibilitySettings,
    setFloatingOrbRunning,
    triggerScreenPeekNative,
    consumeScreenPeekNative,
    setVoiceForegroundActive,
    closePopupIfActive,
    analyzeScreenPeek,
    getSightSystemInstruction,
    analyzeSightSnapshot,
    computeGrayDiff,
    getWifiAndLanInfo,
    wakeLanDevice,
    getNativeLocation,
    compressImageDataUrl,
    getNativeTelemetry,
    hapticTap,
    copyToClipboardNative,
    readClipboardNative,
    openUrlNative,
    runSpeedTest,
    createOrUpdateArtifact,
    exportArtifactToDevice,
    editArtifactWithCali,
    startDeepResearch,
    runDeepResearchJob,
    resumePendingResearch,
    syncHomeWidget,
    fetchWeatherAndCalamity,
    performWebSearch,
    upsertMemoryInBrain,
    generateDynamicGreeting,
    executeVoiceTool,

    async runChatTurn(userMessage, opts) {
      const o = opts || {}, brain = window.CaliVault.getBrain();
      if (!brain) throw new Error("Unlock your encrypted vault first.");
      if (!o.imageDataUrl) { const fast = await tryTier0FastPath(brain, userMessage); if (fast) return fast; }
      if (window.__caliThinkingEmit) window.__caliThinkingEmit("Checking live sensors...");
      const _withCap = (p, fb, ms) => Promise.race([p.catch(() => fb), new Promise((r) => setTimeout(() => r(fb), ms))]);
      const [telemetry, wxBundle] = await Promise.all([
        _withCap(getNativeTelemetry(), { batteryPct: null, isCharging: false, networkConnected: navigator.onLine !== false }, 2200),
        _withCap(fetchWeatherAndCalamity(brain.profile.location || {}), { weather: { status: "Unknown", temp: 29, location: (brain.profile.location && brain.profile.location.label) || "Local" }, calamity: { active: false } }, 3500)
      ]);
      recentTurns.push({ role: "user", text: userMessage }); if (recentTurns.length > 10) recentTurns.shift();
      const buildPayload = (extra) => ({
        user_name: brain.profile.userName || null,
        self_model: brain.self_model,
        memory_context: retrieveRelevantMemories(brain, userMessage, 6).map((m) => ({ key: m.key, category: m.category, value: m.value, details: m.details })),
        grounded_state: {
          current_location: brain.profile.location,
          open_reminders: brain.workspace.tasks.filter((t) => !t.done && t.kind !== "note").map((t) => ({ id: t.id, text: t.text, due_at: t.due_at })),
          saved_notes: brain.workspace.tasks.filter((t) => !t.done && t.kind === "note").map((t) => ({ id: t.id, text: t.text })),
          artifacts_index: (brain.workspace.artifacts || []).slice(0, 12).map((a) => ({ id: a.id, title: a.title, format: a.format, is_image: a.is_image })),
          active_research: (brain.workspace.research_jobs || []).slice(0, 4).map((j) => ({ id: j.id, topic: j.topic, status: j.status }))
        },
        recent_turns: recentTurns.slice(-6), weather: wxBundle.weather, device_telemetry: telemetry, local_clock: getLocalTimeContext(), environment: o.environment || "private", user_message: userMessage, ...(extra || {})
      });
      let turnOut = await callGeminiWithFailover(brain, STATIC_CHAT_SYSTEM_PROMPT, buildPayload(), o.imageDataUrl, { maxTokens: 2048 });
      let res = turnOut.data || {}; const executed = []; let stagedCount = 0, learnedSomething = false;
      const applyOps = async (obj) => {
        const readToolResults = [];
        if (applySelfLearning(brain, obj.self_learning)) learnedSomething = true;
        for (const op of (Array.isArray(obj.memory_ops) ? obj.memory_ops : [])) {
          if (!op || !op.key) continue;
          const existing = brain.memory_core.nodes.find((n) => n.key === op.key);
          if (op.op === "delete" && existing) { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_memory", params: { key: op.key }, title: `Forget memory: ${op.key}`, summary: "Remove this memory from Memory Core.", reason: "Proposed during chat.", before_value: String(existing.value), after_value: null }); stagedCount++; continue; }
          if (existing && String(existing.value).trim() !== String(op.value || "").trim() && !op.key.startsWith("user.")) { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "update_memory", params: { key: op.key, after_value: op.value, details: op.details || op.value, category: op.category, subcategory: op.subcategory, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined }, title: `Update memory: ${op.key}`, summary: "Modify an existing memory node.", reason: "Updated info shared in chat.", before_value: String(existing.value), after_value: String(op.value) }); stagedCount++; continue; }
          upsertMemoryInBrain(brain, { ...op, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined }); learnedSomething = true;
        }
        for (const act of (Array.isArray(obj.actions) ? obj.actions : [])) {
          if (!act || !act.capability) continue; const p = act.params || {};
          if (act.capability === "add_note" && p.text) { brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "note", text: String(p.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() }); executed.push("Note saved"); }
          else if (act.capability === "add_reminder" && p.text) { brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(p.text).trim(), due_at: p.due_at || null, done: false, created_at: new Date().toISOString() }); executed.push("Reminder saved"); }
          else if (act.capability === "complete_item" && p.text) { const hit = brain.workspace.tasks.find((t) => !t.done && t.text.toLowerCase().includes(String(p.text).toLowerCase())); if (hit) { hit.done = true; executed.push("Marked done"); } }
          else if (act.capability === "delete_item") { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_item", params: { text: p.text || "" }, title: `Delete "${p.text || "item"}"?`, summary: "Permanently remove this item.", reason: p.reason || "Requested in chat.", before_value: p.text || null, after_value: null }); stagedCount++; }
          else if (act.capability === "clear_completed") { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "clear_completed", params: {}, title: "Clear completed items?", summary: "Remove all items marked as done.", reason: p.reason || "Requested in chat.", before_value: null, after_value: null }); stagedCount++; }
          else if (act.capability === "log_journal_entry" && (o.environment || "private") === "private") { brain.workspace.journal_entries.unshift({ id: uid("jrn"), timestamp: new Date().toISOString(), title: p.title || "Reflection", raw_text: p.raw_text || userMessage, mood: p.mood || "Reflective", advice_given: p.advice_given || "" }); executed.push("Journal logged"); }
          else if (act.capability === "start_deep_research" && p.topic) { await startDeepResearch(p.topic); executed.push("Background Research started"); }
          else if (act.capability === "open_cali_sight") { emitUiAction("open_sight", { mode: p.mode === "confirm" ? "confirm" : "guide" }); executed.push("Cali Sight opened"); }
          else if (act.capability === "toggle_floating_orb") { await setFloatingOrbRunning(p.enable !== false); executed.push(p.enable !== false ? "Floating Orb on" : "Floating Orb off"); }
          else if (act.capability === "create_artifact" || act.capability === "update_artifact") { if (p.title && p.content) { await createOrUpdateArtifact(brain, p); executed.push("Artifact saved"); } }
          else if (act.capability === "list_artifacts") readToolResults.push({ capability: "list_artifacts", result: { artifacts: (brain.workspace.artifacts || []).map((a) => ({ title: a.title, format: a.format, updated_at: a.updated_at })) } });
          else if (act.capability === "read_artifact") { const q = String(p.title || "").toLowerCase(), hit = (brain.workspace.artifacts || []).find((a) => a.title.toLowerCase().includes(q)); readToolResults.push({ capability: "read_artifact", result: hit ? { ok: true, title: hit.title, content: hit.is_image ? "[Image]" : hit.content.slice(0, 6000) } : { ok: false, error: "Not found" } }); }
          else if (act.capability === "search_web") readToolResults.push({ capability: "search_web", result: await performWebSearch(p.query || userMessage) });
          else if (act.capability === "read_clipboard") readToolResults.push({ capability: "read_clipboard", result: { text: await readClipboardNative() } });
          else if (act.capability === "get_current_location") readToolResults.push({ capability: "get_current_location", result: await getNativeLocation(brain, true) });
          else if (act.capability === "get_network_and_lan") readToolResults.push({ capability: "get_network_and_lan", result: await getWifiAndLanInfo(p.scan_devices !== false) });
          else if (act.capability === "wake_lan_device" && p.mac) readToolResults.push({ capability: "wake_lan_device", result: await wakeLanDevice(p.mac, p.broadcast) });
          else if (act.capability === "open_url" && p.url) { await openUrlNative(p.url); executed.push("Opened browser"); }
          else if (act.capability === "run_speedtest") readToolResults.push({ capability: "run_speedtest", result: await runSpeedTest(Boolean(p.open_fast)) });
        }
        return readToolResults;
      };
      const toolResults = await applyOps(res);
      if (toolResults.length > 0) { executed.push("Live sensor checked"); turnOut = await callGeminiWithFailover(brain, STATIC_CHAT_SYSTEM_PROMPT, buildPayload({ tool_results: toolResults }), null, { maxTokens: 2048 }); res = turnOut.data || {}; await applyOps(res); }
      if (learnedSomething) executed.push("Learned & backed up");
      if (res.message) recentTurns.push({ role: "cali", text: res.message });
      await window.CaliVault.seal(); await syncHomeWidget(brain);
      return { response: res, model: turnOut.model, usedFailover: turnOut.usedFailover, keySlot: turnOut.keySlot, executed: Array.from(new Set(executed)), stagedCount };
    }
  };
})();

/* CALI_V120_BRAIN */
(function () {
  "use strict";
  const B = window.CaliBrain;
  if (!B) return;

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  // Track B: Clean Line Diff Engine for Artifact & Vault Snapshot Diff Viewer
  B.computeLineDiff = function (oldText, newText) {
    const a = String(oldText || "").split(/\r?\n/);
    const b = String(newText || "").split(/\r?\n/);
    const out = [];
    const maxLen = Math.max(a.length, b.length);
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        out.push({ type: "same", text: a[i] }); i++; j++;
      } else if (j < b.length && (i >= a.length || a.slice(i, i + 4).indexOf(b[j]) === -1)) {
        out.push({ type: "add", text: b[j] }); j++;
      } else if (i < a.length) {
        out.push({ type: "del", text: a[i] }); i++;
      }
      if (out.length > maxLen * 2 + 40) break;
    }
    return out;
  };

  B.restoreArtifactSnapshot = async function (artifactId, snapIndex) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Vault locked.");
    const art = (brain.workspace.artifacts || []).find((a) => a.id === artifactId);
    if (!art || !Array.isArray(art.history) || !art.history[snapIndex]) throw new Error("Snapshot not found.");
    const snap = art.history[snapIndex];
    const currentCopy = { title: art.title, content: art.content, at: art.updated_at || new Date().toISOString(), by: "Before restore" };
    art.title = snap.title || art.title;
    art.content = snap.content;
    art.updated_at = new Date().toISOString();
    art.history.splice(snapIndex, 1);
    art.history.unshift(currentCopy);
    art.history = art.history.slice(0, 5);
    await window.CaliVault.seal();
    return art;
  };

  // Track A: Consume Scoped Updates pushed by Cali Agency via Signature ContentProvider
  B.consumeAgencyMemoryUpdates = async function () {
    const { CaliNative } = getPlugins();
    const brain = window.CaliVault.getBrain();
    if (!brain || !CaliNative || !CaliNative.consumeAgencyUpdates) return { ok: false, count: 0 };
    try {
      const res = await CaliNative.consumeAgencyUpdates();
      const updates = (res && Array.isArray(res.updates)) ? res.updates : [];
      let added = 0;
      for (const u of updates) {
        if (!u || !u.value) continue;
        const node = B.upsertMemoryInBrain(brain, {
          key: u.key || ("agency." + Date.now()),
          category: u.category || "goals",
          subcategory: u.source_app || "cali_agency",
          value: String(u.value),
          details: String(u.details || u.value)
        });
        if (node) { node.scope = "shared"; added++; }
      }
      if (added > 0) await window.CaliVault.seal();
      return { ok: true, count: added };
    } catch {
      return { ok: false, count: 0 };
    }
  };

  // Track B: Play-Protect-Safe GitHub Releases Self-Updater
  B.checkGithubReleaseUpdate = async function (currentVer) {
    const cur = String(currentVer || "0.12.0").replace(/^v/i, "");
    const url = "https://api.github.com/repos/markolybrx/cali-ai-journal/releases/latest";
    const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
    if (res.status === 404) {
      return { ok: true, hasUpdate: false, currentVersion: cur, latestVersion: cur, note: "No GitHub Release published yet. Builds are in Actions Artifacts." };
    }
    if (!res.ok) throw new Error("GitHub Releases API HTTP " + res.status);
    const rel = await res.json();
    const latest = String(rel.tag_name || rel.name || cur).replace(/^v/i, "");
    const apkAsset = Array.isArray(rel.assets) ? rel.assets.find((a) => /\.apk$/i.test(a.name || "")) : null;
    const toNums = (v) => v.split(".").map((n) => parseInt(n, 10) || 0);
    const a = toNums(cur), b = toNums(latest);
    let newer = false;
    for (let i = 0; i < 3; i++) {
      if ((b[i] || 0) > (a[i] || 0)) { newer = true; break; }
      if ((b[i] || 0) < (a[i] || 0)) break;
    }
    return {
      ok: true,
      hasUpdate: newer,
      currentVersion: cur,
      latestVersion: latest,
      releaseUrl: (apkAsset && apkAsset.browser_download_url) || rel.html_url || "https://github.com/markolybrx/cali-ai-journal/releases",
      notes: String(rel.body || "").slice(0, 320),
      apkName: apkAsset ? apkAsset.name : ""
    };
  };

  // Track C: On-Device Calendar, Contacts, Alarms, Dial/SMS & Media Controller
  B.getCalendarEvents = async function (days, requestPerm) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.getUpcomingEvents) return { ok: false, events: [], error: "Requires Android APK" };
    return await CaliAndroidData.getUpcomingEvents({ days: days || 7, requestPerm: Boolean(requestPerm) });
  };
  B.addCalendarEvent = async function (evt) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.addCalendarEvent) return { ok: false, error: "Requires Android APK" };
    return await CaliAndroidData.addCalendarEvent(evt || {});
  };
  B.searchContactsNative = async function (query, requestPerm) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.searchContacts) return { ok: false, contacts: [], error: "Requires Android APK" };
    return await CaliAndroidData.searchContacts({ query: String(query || ""), requestPerm: Boolean(requestPerm) });
  };
  B.setSystemAlarmNative = async function (hour, minute, message) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.setSystemAlarm) return { ok: false, error: "Requires Android APK" };
    return await CaliAndroidData.setSystemAlarm({ hour, minute, message: message || "Cali Alarm" });
  };
  B.dialContactNative = async function (phone) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.dialNumber) return { ok: false };
    return await CaliAndroidData.dialNumber({ phone });
  };
  B.draftSmsNative = async function (phone, body) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.draftSms) return { ok: false };
    return await CaliAndroidData.draftSms({ phone, body: body || "" });
  };
  B.controlMediaNative = async function (action) {
    const { CaliAndroidData } = getPlugins();
    if (!CaliAndroidData || !CaliAndroidData.controlMedia) return { ok: false };
    return await CaliAndroidData.controlMedia({ action: action || "play_pause" });
  };

  // Track C: "Cali Flows" Local Deterministic Automation Engine (0 LLM Tokens)
  B.runCaliFlow = async function (flowId) {
    const brain = window.CaliVault.getBrain();
    if (!brain || !Array.isArray(brain.workspace.flows)) return { ok: false, error: "No flows found" };
    const flow = brain.workspace.flows.find((f) => f.id === flowId);
    if (!flow) return { ok: false, error: "Flow not found" };
    const act = flow.actionType;
    const val = String(flow.actionValue || "").trim();
    let detail = "Executed";
    if (act === "wake_lan") {
      const r = await B.wakeLanDevice(val);
      detail = r && r.ok ? ("Wake packet sent to " + val) : (r.error || "Enter a MAC address in Flow");
    } else if (act === "stealth_quiet") {
      brain.profile.prefs.quietHours = true;
      document.body.classList.add("cinema-stealth");
      await B.syncHomeWidget(brain);
      detail = "Quiet Hours & Cinema Stealth enabled";
    } else if (act === "open_voice") {
      if (window.__caliV11Launch) window.__caliV11Launch("voice", false);
      else if (typeof launchVoiceHud === "function") launchVoiceHud(null);
      detail = "Launched Live Voice";
    } else if (act === "open_sight") {
      if (window.CaliSightUI && window.CaliSightUI.open) window.CaliSightUI.open("guide");
      detail = "Launched Cali Sight";
    } else if (act === "media_play_pause") {
      await B.controlMediaNative("play_pause");
      detail = "Toggled Media Play/Pause";
    } else if (act === "start_research" && val) {
      await B.startDeepResearch(val);
      detail = "Started Deep Research: " + val;
    } else if (act === "set_alarm") {
      const m = val.match(/^(\d{1,2}):(\d{2})/);
      await B.setSystemAlarmNative(m ? parseInt(m[1], 10) : 7, m ? parseInt(m[2], 10) : 0, flow.name);
      detail = "Alarm dialog opened";
    }
    flow.lastRunAt = new Date().toISOString();
    await window.CaliVault.seal();
    return { ok: true, flow: flow.name, detail };
  };

  B.evaluateCaliFlows = async function (triggerType, triggerValue) {
    const brain = window.CaliVault.getBrain();
    if (!brain || !Array.isArray(brain.workspace.flows)) return [];
    const results = [];
    const now = Date.now();
    for (const f of brain.workspace.flows) {
      if (!f.enabled || f.triggerType !== triggerType) continue;
      if (f.lastRunAt && (now - new Date(f.lastRunAt).getTime()) < 5 * 60 * 1000) continue;
      let matched = false;
      if (triggerType === "wifi_ssid" && f.triggerValue && String(triggerValue || "").toLowerCase().includes(f.triggerValue.toLowerCase())) matched = true;
      else if (triggerType === "battery_below" && Number(triggerValue) > 0 && Number(triggerValue) <= Number(f.triggerValue || 20)) matched = true;
      else if (triggerType === "nfc_tag" && (!f.triggerValue || String(triggerValue || "").toLowerCase().includes(f.triggerValue.toLowerCase()))) matched = true;
      else if (triggerType === "charging" && Boolean(triggerValue) === (String(f.triggerValue || "true") === "true")) matched = true;
      if (matched) results.push(await B.runCaliFlow(f.id));
    }
    return results;
  };

  // Register new Track C Voice Tools & extend executeVoiceTool
  if (Array.isArray(B.LIVE_VOICE_TOOLS) && B.LIVE_VOICE_TOOLS[0] && Array.isArray(B.LIVE_VOICE_TOOLS[0].functionDeclarations)) {
    const decls = B.LIVE_VOICE_TOOLS[0].functionDeclarations;
    const extras = [
      { name: "get_calendar_events", description: "Read upcoming events from the user's on-device Android Calendar.", parameters: { type: "OBJECT", properties: { days: { type: "INTEGER" } } } },
      { name: "add_calendar_event", description: "Open native Android Calendar to save an event.", parameters: { type: "OBJECT", properties: { title: { type: "STRING" }, location: { type: "STRING" } }, required: ["title"] } },
      { name: "find_contact", description: "Search on-device Android Contacts by name.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "set_system_alarm", description: "Set a native Android system clock alarm.", parameters: { type: "OBJECT", properties: { hour: { type: "INTEGER" }, minute: { type: "INTEGER" }, message: { type: "STRING" } }, required: ["hour", "minute"] } },
      { name: "control_media", description: "Control phone music playback (play_pause, next, previous, volume_up, volume_down).", parameters: { type: "OBJECT", properties: { action: { type: "STRING" } }, required: ["action"] } }
    ];
    for (const ex of extras) {
      if (!decls.some((d) => d.name === ex.name)) decls.push(ex);
    }
  }

  const origExecVoice = B.executeVoiceTool;
  B.executeVoiceTool = async function (name, args) {
    const a = args || {};
    if (name === "get_calendar_events") return { result: await B.getCalendarEvents(a.days || 7, true), mutated: false, label: "Calendar checked" };
    if (name === "add_calendar_event") return { result: await B.addCalendarEvent(a), mutated: false, label: "Calendar opened" };
    if (name === "find_contact") return { result: await B.searchContactsNative(a.query || "", true), mutated: false, label: "Contacts checked" };
    if (name === "set_system_alarm") return { result: await B.setSystemAlarmNative(a.hour, a.minute, a.message), mutated: false, label: "Alarm set" };
    if (name === "control_media") return { result: await B.controlMediaNative(a.action || "play_pause"), mutated: false, label: "Media controlled" };
    return await origExecVoice(name, args);
  };

  // Tier-0 Fast-Path extension for Calendar, Media & Alarms inside runChatTurn
  const origChatTurn = B.runChatTurn.bind(B);
  B.runChatTurn = async function (userMessage, opts) {
    const clean = String(userMessage || "").toLowerCase().trim().replace(/[.!?]+$/g, "");
    if (/^(pause|play|resume)\s+(my\s+)?(music|spotify|media|audio|song)$/i.test(clean)) {
      await B.controlMediaNative("play_pause");
      return { response: { status: "ok", message: "Toggled your media playback.", suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Media toggled"], stagedCount: 0 };
    }
    if (/^(next|skip)\s+(track|song|music)$/i.test(clean)) {
      await B.controlMediaNative("next");
      return { response: { status: "ok", message: "Skipped to the next track.", suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Next track"], stagedCount: 0 };
    }
    const alarmMatch = clean.match(/^set\s+(?:an?\s+)?alarm\s+(?:for\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (alarmMatch) {
      let hr = parseInt(alarmMatch[1], 10);
      const mn = parseInt(alarmMatch[2] || "0", 10);
      const ap = (alarmMatch[3] || "").toLowerCase();
      if (ap === "pm" && hr < 12) hr += 12;
      if (ap === "am" && hr === 12) hr = 0;
      await B.setSystemAlarmNative(hr, mn, "Cali Alarm");
      return { response: { status: "ok", message: `Opened Android Clock to set your ${String(hr).padStart(2, "0")}:${String(mn).padStart(2, "0")} alarm.`, suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Alarm opened"], stagedCount: 0 };
    }
    return await origChatTurn(userMessage, opts);
  };
})();
/* CALI_V121_BRAIN */
(function () {
  "use strict";
  const B = window.CaliBrain;
  if (!B) return;

  let thinkingListener = null;
  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  window.__caliThinkingEmit = function (msg) {
    if (typeof thinkingListener === "function") {
      try { thinkingListener(String(msg || "")); } catch {}
    }
  };

  B.setThinkingListener = function (fn) { thinkingListener = fn; };
  B.cancelActiveTurn = function () {
    if (window.__caliActiveAbortCtrl) {
      try { window.__caliActiveAbortCtrl.abort(); } catch {}
    }
  };

  // Wrap runChatTurn with a hard 45s watchdog & clear diagnostic error messages
  const prevRunChatTurn = B.runChatTurn.bind(B);
  B.runChatTurn = async function (userMessage, opts) {
    if (navigator.onLine === false) {
      throw new Error("Offline: No internet connection detected. Check Wi-Fi or mobile data and tap Retry.");
    }
    const ac = new AbortController();
    window.__caliActiveAbortCtrl = ac;
    let watchdogId = null;
    try {
      const watchdog = new Promise((_, reject) => {
        watchdogId = setTimeout(() => {
          try { ac.abort(); } catch {}
          reject(new Error("Request timed out after 45s. All API keys or network routes stalled — tap Retry or check Control -> Brain."));
        }, 45000);
      });
      const abortPromise = new Promise((_, reject) => {
        ac.signal.addEventListener("abort", () => reject(new Error("Canceled by user.")), { once: true });
      });
      return await Promise.race([prevRunChatTurn(userMessage, opts), watchdog, abortPromise]);
    } finally {
      if (watchdogId) clearTimeout(watchdogId);
      if (window.__caliActiveAbortCtrl === ac) window.__caliActiveAbortCtrl = null;
    }
  };

  // === EXPANDED LAN HUB (PROBE, CAST INSPECT, LOCAL HTTP SMART CONTROLS) ===
  B.probeLanDevice = async function (ip) {
    const { CaliLan } = getPlugins();
    if (!CaliLan || !CaliLan.probeDevice) return { ok: false, error: "Native LAN probe requires installed Android APK." };
    return await CaliLan.probeDevice({ ip: String(ip || "").trim() });
  };

  B.executeLanHttpControl = async function (ctrl) {
    if (!ctrl || !ctrl.url) return { ok: false, error: "Missing target URL" };
    const { CaliLan } = getPlugins();
    const headers = {};
    if (ctrl.token && String(ctrl.token).trim()) {
      headers["Authorization"] = "Bearer " + String(ctrl.token).trim();
    }
    if (CaliLan && CaliLan.httpRequest) {
      return await CaliLan.httpRequest({
        url: String(ctrl.url).trim(),
        method: String(ctrl.method || "GET").toUpperCase(),
        headers,
        body: String(ctrl.body || ""),
        timeoutMs: 5000
      });
    }
    try {
      const res = await fetch(ctrl.url, { method: ctrl.method || "GET", headers, body: ctrl.body || undefined });
      const text = await res.text().catch(() => "");
      return { ok: res.ok, status: res.status, body: text.slice(0, 1000) };
    } catch (err) {
      return { ok: false, status: 0, error: err.message };
    }
  };

  B.inspectCastDevice = async function (ip) {
    const cleanIp = String(ip || "").trim();
    if (!cleanIp) return { ok: false, error: "Missing IP" };
    const r = await B.executeLanHttpControl({ url: "http://" + cleanIp + ":8008/setup/eureka_info", method: "GET" });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || ("HTTP " + (r && r.status)) };
    try {
      const j = JSON.parse(r.body);
      return { ok: true, name: j.name || cleanIp, ssid: j.ssid || "", ip: cleanIp, build: j.cast_build_revision || "", raw: j };
    } catch {
      return { ok: true, name: cleanIp, body: (r.body || "").slice(0, 300) };
    }
  };

  B.saveLanDeviceProfile = async function (profile) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    brain.workspace.lanDevices = Array.isArray(brain.workspace.lanDevices) ? brain.workspace.lanDevices : [];
    const ip = String(profile.ip || "").trim();
    let dev = brain.workspace.lanDevices.find((d) => (profile.id && d.id === profile.id) || (ip && d.ip === ip));
    if (dev) {
      Object.assign(dev, profile, { updatedAt: new Date().toISOString() });
    } else {
      dev = {
        id: "dev_" + Math.random().toString(36).slice(2, 9),
        name: profile.name || ip || "LAN Device",
        ip,
        mac: profile.mac || "",
        port: profile.port || 80,
        service: profile.service || "lan",
        controls: Array.isArray(profile.controls) ? profile.controls : [],
        updatedAt: new Date().toISOString()
      };
      brain.workspace.lanDevices.unshift(dev);
    }
    await window.CaliVault.seal();
    return dev;
  };

  // === DIFF-BASED WEB & PRICE WATCHERS (0 LLM TOKENS UNTIL CONTENT CHANGES) ===
  B.addWebWatcher = async function (input) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const url = String(input.url || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("Enter a valid http:// or https:// URL.");
    brain.workspace.watchers = Array.isArray(brain.workspace.watchers) ? brain.workspace.watchers : [];
    const w = {
      id: "wat_" + Math.random().toString(36).slice(2, 9),
      name: String(input.name || url.replace(/^https?:\/\//i, "").slice(0, 32)).trim(),
      url,
      keyword: String(input.keyword || "").trim(),
      lastSnapshot: "",
      lastCheckedAt: null,
      lastChangedAt: null,
      lastDiffSummary: "Not checked yet",
      changed: false
    };
    brain.workspace.watchers.unshift(w);
    await window.CaliVault.seal();
    return w;
  };

  B.checkWebWatcher = async function (watcherId) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const w = (brain.workspace.watchers || []).find((x) => x.id === watcherId);
    if (!w) throw new Error("Watcher not found.");
    const { CapacitorHttp } = getPlugins();
    let html = "";
    if (CapacitorHttp && CapacitorHttp.get) {
      const res = await CapacitorHttp.get({ url: w.url, connectTimeout: 7000, readTimeout: 7000, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } });
      html = String(res.data || "");
    } else {
      const res = await fetch(w.url);
      html = await res.text();
    }
    const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
    let snippet = clean.slice(0, 2200);
    if (w.keyword) {
      const idx = clean.toLowerCase().indexOf(w.keyword.toLowerCase());
      if (idx >= 0) snippet = clean.slice(Math.max(0, idx - 180), idx + 800);
    }
    const now = new Date().toISOString();
    w.lastCheckedAt = now;
    if (!w.lastSnapshot) {
      w.lastSnapshot = snippet;
      w.changed = false;
      w.lastDiffSummary = "Baseline captured (" + snippet.length + " chars)";
    } else if (w.lastSnapshot !== snippet) {
      const diff = B.computeLineDiff ? B.computeLineDiff(w.lastSnapshot, snippet) : [];
      const adds = diff.filter((d) => d.type === "add").map((d) => d.text).slice(0, 3);
      w.lastSnapshot = snippet;
      w.changed = true;
      w.lastChangedAt = now;
      w.lastDiffSummary = adds.length ? ("Changed: " + adds.join(" | ").slice(0, 140)) : "Page content changed";
    } else {
      w.changed = false;
      w.lastDiffSummary = "No changes detected";
    }
    await window.CaliVault.seal();
    return w;
  };

  // === STENN.APP SNIPPET FORMATTER ===
  B.formatStennSnippet = function (art) {
    if (!art) return "";
    const slug = String(art.title || "snippet").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 14) || "snip";
    return JSON.stringify({
      source: "cali.dev",
      format: "stenn-snippet-v1",
      shortcut: ";" + slug,
      label: art.title || "Cali Snippet",
      content: art.is_image ? "[Image Artifact]" : String(art.content || ""),
      updatedAt: art.updated_at || new Date().toISOString()
    }, null, 2);
  };
})();
/* CALI_V130_BRAIN */
(function () {
  "use strict";
  const B = window.CaliBrain;
  if (!B) return;

  const catalogCache = new Map();
  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function getOrderedKeys(brain, preferWorker) {
    if (!brain || !brain.keys) return [];
    const k0 = String(brain.keys.K0 || "").trim();
    const pool = Array.isArray(brain.keys.pool) ? brain.keys.pool.map((x) => String(x || "").trim()).filter(Boolean) : [];
    const arr = preferWorker && pool.length ? [...pool, k0] : [k0, ...pool];
    return Array.from(new Set(arr.filter(Boolean)));
  }

  function pickBestCodingModel(brain) {
    const mod = (brain && brain.profile && brain.profile.models) || {};
    if (mod.coderPrimary && mod.coderPrimary.trim()) return mod.coderPrimary.trim();
    const avail = Array.isArray(mod.availableChat) ? mod.availableChat.map((x) => x.id) : [];
    const pro = avail.find((id) => /2\.5-pro|3\..*-pro/i.test(id));
    if (pro) return pro;
    const flash = avail.find((id) => /flash/i.test(id) && !/lite/i.test(id));
    if (flash) return flash;
    return mod.chatSecondary || mod.chatPrimary || "gemini-2.5-flash";
  }

  // =========================================================================
  // 1. LOCAL / LAN .GGUF LLM BRIDGE (llama-server / Ollama OpenAI-Compatible)
  // =========================================================================
  B.callLocalLlm = async function (brain, sysPrompt, userPrompt, opts) {
    const o = opts || {};
    const cfg = brain && brain.keys && brain.keys.localLlm;
    if (!cfg || !cfg.baseUrl) throw new Error("Configure a Local/LAN LLM Base URL first.");
    const url = String(cfg.baseUrl).replace(/\/+$/, "") + "/chat/completions";
    const msgs = [];
    if (sysPrompt) msgs.push({ role: "system", content: sysPrompt });
    msgs.push({ role: "user", content: String(userPrompt || "") });
    const bodyObj = {
      model: String(cfg.model || "local-gguf").trim(),
      messages: msgs,
      temperature: o.temperature ?? 0.35,
      max_tokens: o.maxTokens || 2048
    };
    const headers = { "Content-Type": "application/json" };
    if (cfg.apiKey && String(cfg.apiKey).trim()) headers["Authorization"] = "Bearer " + String(cfg.apiKey).trim();
    const { CaliLan } = getPlugins();
    let rawText = "";
    if (CaliLan && CaliLan.httpRequest) {
      const r = await CaliLan.httpRequest({ url, method: "POST", headers, body: JSON.stringify(bodyObj), timeoutMs: o.timeoutMs || 12000 });
      if (!r || !r.ok) throw new Error("Local LLM error: " + ((r && r.error) || ("HTTP " + (r && r.status))));
      rawText = r.body || "";
    } else {
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(bodyObj) });
      if (!res.ok) throw new Error("Local LLM HTTP " + res.status);
      rawText = await res.text();
    }
    const parsed = JSON.parse(rawText);
    const content = String(parsed?.choices?.[0]?.message?.content || "").trim();
    if (!content) throw new Error("Local LLM returned empty output.");
    return { text: content, model: bodyObj.model + " (Local .gguf)" };
  };

  B.testLocalLlmConnection = async function () {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const r = await B.callLocalLlm(brain, "Reply with OK only.", "Ping", { maxTokens: 16, timeoutMs: 7000 });
    return { ok: true, model: r.model, reply: r.text.slice(0, 60) };
  };

  // =========================================================================
  // 2. RAW HIGH-BUDGET (8192-TOKEN) STUDIO CODER + ANTI-SLOP + 2-PASS POLISH
  // =========================================================================
  const ANTI_SLOP_CRAFT_RULES = [
    "You are Cali Studio Coder — a principal frontend engineer and UI designer building production-grade single-file artifacts for a mobile-first Android Canvas viewer.",
    "STRICT ENGINEERING & DESIGN MANDATES:",
    "1. MOBILE-FIRST RESPONSIVE: Design cleanly for 360px-430px vertical phone screens FIRST (stacked cards, touch targets >= 44px, 100dvh, zero horizontal overflow, NEVER squished desktop sidebars!). Use responsive grid/flex upgrades above 768px.",
    "2. RICH REAL INTERACTIVITY: Every UI MUST have genuine working JavaScript interactivity — interactive controls, tappable/draggable elements, live filters, smooth requestAnimationFrame animations, real state updates, and meaningful sample data. NEVER draw empty boxes with static placeholder dots.",
    "3. VISUAL CRAFT: Cohesive dark glassmorphic or crisp editorial palette, clear typographic hierarchy, intentional spacing, subtle gradients/glows, and crisp inline SVG icons (ZERO emojis anywhere).",
    "4. COMPLETE SELF-CONTAINED CODE: Output ONLY the complete raw file code (e.g. <!DOCTYPE html>...</html> for HTML) with ZERO markdown fences, ZERO conversational filler, and ZERO TODO/placeholder comments."
  ].join("\n");

  function stripCodeFences(raw) {
    let s = String(raw || "").trim();
    const fenced = s.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```\s*$/);
    if (fenced) return fenced[1].trim();
    const anyFence = s.match(/```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```/);
    if (anyFence && anyFence[1].length > s.length * 0.5) return anyFence[1].trim();
    return s;
  }

  async function callRawCoderModel(brain, sysPrompt, userPrompt, opts) {
    const o = opts || {};
    const keys = getOrderedKeys(brain, Boolean(o.preferWorker));
    const primaryModel = o.model || pickBestCodingModel(brain);
    const mod = (brain && brain.profile && brain.profile.models) || {};
    const models = Array.from(new Set([primaryModel, mod.chatPrimary, mod.chatSecondary].filter(Boolean)));
    let lastErr = "No coding model responded.";

    for (const model of models) {
      for (let ki = 0; ki < keys.length; ki++) {
        const apiKey = keys[ki];
        if (window.__caliThinkingEmit) window.__caliThinkingEmit("Studio Coder (" + model + " / K" + ki + ")...");
        const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey);
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), o.timeoutMs || 38000);
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: sysPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: { temperature: o.temperature ?? 0.35, maxOutputTokens: o.maxTokens || 8192 }
            }),
            signal: ctrl.signal
          });
          clearTimeout(tm);
          if (!res.ok) {
            const t = await res.text().catch(() => "");
            lastErr = model + " HTTP " + res.status + ": " + t.slice(0, 100);
            if (res.status === 404 || res.status === 400) break;
            continue;
          }
          const d = await res.json();
          const raw = String(d?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          if (raw) return { code: stripCodeFences(raw), model };
        } catch (err) {
          clearTimeout(tm);
          lastErr = model + ": " + (err.message || "timeout");
        }
      }
    }

    // Emergency OpenAI-compatible or Local .gguf fallback for coding
    const ep = brain && brain.keys && brain.keys.emergencyProvider;
    if (ep && ep.enabled && ep.apiKey) {
      const base = String(ep.baseUrl || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
      const res = await fetch(base + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + ep.apiKey.trim() },
        body: JSON.stringify({ model: ep.model || "llama-3.3-70b-versatile", messages: [{ role: "system", content: sysPrompt }, { role: "user", content: userPrompt }], max_tokens: 8192, temperature: 0.35 })
      });
      if (res.ok) {
        const j = await res.json();
        const raw = String(j?.choices?.[0]?.message?.content || "").trim();
        if (raw) return { code: stripCodeFences(raw), model: (ep.model || "Backup") + " (Emergency)" };
      }
    }
    if (brain && brain.keys && brain.keys.localLlm && brain.keys.localLlm.enabled) {
      const loc = await B.callLocalLlm(brain, sysPrompt, userPrompt, { maxTokens: 4096, timeoutMs: 35000 });
      return { code: stripCodeFences(loc.text), model: loc.model };
    }
    throw new Error("Studio Coder failed: " + lastErr);
  }

  function resolveActiveSkill(brain, skillSlugOrPrompt) {
    const skills = (brain && brain.workspace && Array.isArray(brain.workspace.skills)) ? brain.workspace.skills : [];
    if (!skills.length) return null;
    const raw = String(skillSlugOrPrompt || "").trim();
    if (!raw) return null;
    const direct = skills.find((s) => s.slug === raw || s.id === raw || s.name.toLowerCase() === raw.toLowerCase());
    if (direct) return direct;
    const atMatch = raw.match(/@([a-z0-9_-]+)/i);
    if (atMatch) {
      const q = atMatch[1].toLowerCase();
      return skills.find((s) => s.slug.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) || null;
    }
    return null;
  }

  B.generateStudioArtifact = async function (opts) {
    const o = opts || {};
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const spec = String(o.spec || "").trim();
    if (!spec) throw new Error("Describe what you want Cali to build.");
    const format = String(o.format || "html").toLowerCase();
    const title = String(o.title || spec.slice(0, 42)).trim();
    const skill = resolveActiveSkill(brain, o.skillSlug || spec);
    const skillContext = skill ? ("\n\nACTIVE SPECIALIST SKILL (" + skill.name + "):\n" + String(skill.content || "").slice(0, 3200)) : "";
    const sysPrompt = ANTI_SLOP_CRAFT_RULES + skillContext;
    const buildPrompt = [
      "TARGET FORMAT: " + format.toUpperCase(),
      "TITLE: " + title,
      "USER REQUEST: " + spec,
      o.existingContent ? ("\nEXISTING CODE TO IMPROVE/REWRITE:\n" + String(o.existingContent).slice(0, 12000)) : "",
      "\nOutput ONLY the complete production-ready " + format.toUpperCase() + " code now."
    ].join("\n");

    const pass1 = await callRawCoderModel(brain, sysPrompt, buildPrompt, { maxTokens: 8192 });
    let finalCode = pass1.code;
    let usedModel = pass1.model;
    let polished = false;

    const doTwoPass = typeof o.twoPass === "boolean" ? o.twoPass : Boolean(brain.profile.models && brain.profile.models.coderTwoPass);
    if (doTwoPass && (format === "html" || format === "svg") && finalCode.length > 120) {
      try {
        if (window.__caliThinkingEmit) window.__caliThinkingEmit("Pass 2: Reality Checker & UI Polish...");
        const reviewSys = "You are a senior Code Reviewer & Mobile UI Reality Checker. Audit the provided single-file " + format.toUpperCase() + " for: mobile-screen overflow (<430px), squished sidebars, dead buttons, flat/lazy visuals, missing interactivity, or JS syntax errors. Output ONLY the upgraded, complete, bug-free raw " + format.toUpperCase() + " code with ZERO markdown fences or explanations.";
        const pass2 = await callRawCoderModel(brain, reviewSys, "ORIGINAL GOAL: " + spec + "\n\nDRAFT CODE TO UPGRADE:\n" + finalCode.slice(0, 18000), { preferWorker: true, maxTokens: 8192, temperature: 0.25 });
        if (pass2.code && pass2.code.length > finalCode.length * 0.6) {
          finalCode = pass2.code;
          usedModel = pass1.model + " + 2-Pass Polish";
          polished = true;
        }
      } catch {}
    }

    const art = await B.createOrUpdateArtifact(brain, {
      id: o.artifactId || null,
      title,
      format,
      content: finalCode
    });
    return { artifact: art, model: usedModel, skillName: skill ? skill.name : null, polished };
  };

  // Upgrade In-Artifact Co-Pilot to use the 8192-token raw Studio Coder for HTML/SVG/code files!
  const prevEditArtifact = B.editArtifactWithCali;
  B.editArtifactWithCali = async function (artifactId, instruction, extraOpts) {
    const brain = window.CaliVault.getBrain();
    const art = brain && (brain.workspace.artifacts || []).find((a) => a.id === artifactId);
    const fmt = art ? String(art.format || "").toLowerCase() : "";
    const isCodeArt = art && !art.is_image && ["html", "htm", "svg", "js", "ts", "css", "py"].includes(fmt);
    if (isCodeArt) {
      const eo = extraOpts || {};
      const r = await B.generateStudioArtifact({
        artifactId: art.id,
        title: art.title,
        format: fmt,
        spec: instruction,
        existingContent: art.content,
        skillSlug: eo.skillSlug || instruction,
        twoPass: eo.twoPass
      });
      return {
        artifact: r.artifact,
        reply: "Updated via Studio Coder (" + r.model + (r.skillName ? " • @" + r.skillName : "") + ").",
        updated: true,
        model: r.model
      };
    }
    return await prevEditArtifact(artifactId, instruction);
  };

  // =========================================================================
  // 3. GITHUB msitarzewski/agency-agents SKILL BROWSER & CUSTOM IMPORTER
  // =========================================================================
  async function httpGetText(url, extraHeaders) {
    const headers = Object.assign({ "User-Agent": "CaliCompanion/0.13.0 (cali.dev)" }, extraHeaders || {});
    const { CapacitorHttp } = getPlugins();
    if (CapacitorHttp && CapacitorHttp.get) {
      const res = await CapacitorHttp.get({ url, connectTimeout: 8000, readTimeout: 8000, headers });
      if (res.status >= 400) throw new Error("HTTP " + res.status);
      return typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    }
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.text();
  }

  B.fetchAgencyAgentsCatalog = async function (division) {
    const div = String(division || "engineering").toLowerCase();
    const cached = catalogCache.get(div);
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached.items;
    const url = "https://api.github.com/repos/msitarzewski/agency-agents/contents/" + encodeURIComponent(div);
    const raw = await httpGetText(url, { Accept: "application/vnd.github+json" });
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) throw new Error("Unexpected GitHub catalog response.");
    const items = arr
      .filter((f) => f && f.type === "file" && /\.md$/i.test(f.name || "") && !/^readme\.md$/i.test(f.name || ""))
      .map((f) => ({
        name: f.name.replace(/\.md$/i, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        slug: f.name.replace(/\.md$/i, "").toLowerCase(),
        division: div,
        downloadUrl: f.download_url || ("https://raw.githubusercontent.com/msitarzewski/agency-agents/main/" + div + "/" + f.name)
      }));
    catalogCache.set(div, { at: Date.now(), items });
    return items;
  };

  function normalizeGithubRawUrl(url) {
    const u = String(url || "").trim();
    const m = u.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
    if (m) return "https://raw.githubusercontent.com/" + m[1] + "/" + m[2] + "/" + m[3];
    return u;
  }

  function parseSkillMarkdown(md, fallbackName, division, sourceUrl) {
    const text = String(md || "").trim();
    let name = fallbackName || "Custom Skill";
    let desc = "";
    const fm = text.match(/^---\s*\n([\s\S]*?)\n---/);
    if (fm) {
      const nm = fm[1].match(/^name:\s*(.+)$/mi);
      const dm = fm[1].match(/^description:\s*(.+)$/mi);
      if (nm) name = nm[1].replace(/^["']|["']$/g, "").trim();
      if (dm) desc = dm[1].replace(/^["']|["']$/g, "").trim();
    } else {
      const h1 = text.match(/^#\s+(.+)$/m);
      if (h1) name = h1[1].replace(/[*`]/g, "").trim();
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || ("skill-" + Date.now());
    return {
      id: "sk_" + slug,
      slug,
      name,
      description: desc || (division ? ("Specialist in " + division) : "Custom SKILL.md"),
      division: division || "custom",
      sourceUrl: sourceUrl || "",
      content: text.slice(0, 8000),
      installedAt: new Date().toISOString()
    };
  }

  B.installSkillFromUrl = async function (rawUrl, meta) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const cleanUrl = normalizeGithubRawUrl(rawUrl);
    if (!/^https?:\/\//i.test(cleanUrl)) throw new Error("Enter a valid GitHub or raw Markdown URL.");
    const md = await httpGetText(cleanUrl);
    const m = meta || {};
    const skill = parseSkillMarkdown(md, m.name, m.division || "custom", cleanUrl);
    brain.workspace.skills = Array.isArray(brain.workspace.skills) ? brain.workspace.skills : [];
    const idx = brain.workspace.skills.findIndex((s) => s.slug === skill.slug || s.sourceUrl === cleanUrl);
    if (idx >= 0) brain.workspace.skills[idx] = skill;
    else brain.workspace.skills.unshift(skill);
    await window.CaliVault.seal();
    return skill;
  };

  B.installSkillFromText = async function (mdText, filename) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const base = String(filename || "custom-skill").replace(/\.md$/i, "");
    const skill = parseSkillMarkdown(mdText, base, "local", "local://" + base);
    brain.workspace.skills = Array.isArray(brain.workspace.skills) ? brain.workspace.skills : [];
    const idx = brain.workspace.skills.findIndex((s) => s.slug === skill.slug);
    if (idx >= 0) brain.workspace.skills[idx] = skill;
    else brain.workspace.skills.unshift(skill);
    await window.CaliVault.seal();
    return skill;
  };

  B.installAgencyStarterPack = async function () {
    const targets = [
      { div: "engineering", match: /frontend/i },
      { div: "design", match: /ui-designer|ui_designer/i },
      { div: "design", match: /ux-architect|ux_architect/i },
      { div: "testing", match: /reality-checker|code-review/i }
    ];
    const installed = [];
    for (const t of targets) {
      try {
        const list = await B.fetchAgencyAgentsCatalog(t.div);
        const hit = list.find((item) => t.match.test(item.slug) || t.match.test(item.name)) || list[0];
        if (hit) installed.push(await B.installSkillFromUrl(hit.downloadUrl, hit));
      } catch {}
    }
    return installed;
  };

  // =========================================================================
  // 4. HYBRID SEMANTIC + GRAPH MEMORY CORE (OFFLINE TF-IDF + CACHED EMBEDDINGS)
  // =========================================================================
  function buildNgramMap(text) {
    const clean = String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    const map = new Map();
    if (!clean) return map;
    const words = clean.split(" ").filter((w) => w.length > 2);
    for (const w of words) {
      map.set("w:" + w, (map.get("w:" + w) || 0) + 2.0);
      if (w.length >= 4) {
        for (let i = 0; i <= w.length - 3; i++) {
          const tri = "g:" + w.slice(i, i + 3);
          map.set(tri, (map.get(tri) || 0) + 0.5);
        }
      }
    }
    return map;
  }

  function sparseCosine(mapA, mapB) {
    if (!mapA.size || !mapB.size) return 0;
    let dot = 0, normA = 0, normB = 0;
    mapA.forEach((v, k) => { normA += v * v; if (mapB.has(k)) dot += v * mapB.get(k); });
    mapB.forEach((v) => { normB += v * v; });
    return (normA && normB) ? (dot / (Math.sqrt(normA) * Math.sqrt(normB))) : 0;
  }

  function denseCosine(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return (na && nb) ? (dot / (Math.sqrt(na) * Math.sqrt(nb))) : 0;
  }

  async function embedTextGemini(brain, text) {
    const keys = getOrderedKeys(brain, true);
    if (!keys.length || navigator.onLine === false) return null;
    const models = ["text-embedding-004", "gemini-embedding-001"];
    for (const m of models) {
      try {
        const url = "https://generativelanguage.googleapis.com/v1beta/models/" + m + ":embedContent?key=" + encodeURIComponent(keys[0]);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: { parts: [{ text: String(text || "").slice(0, 1200) }] }, outputDimensionality: 64 })
        });
        if (!res.ok) continue;
        const d = await res.json();
        const vals = d && d.embedding && Array.isArray(d.embedding.values) ? d.embedding.values : null;
        if (vals && vals.length) return vals.slice(0, 64).map((v) => Number(v.toFixed(4)));
      } catch {}
    }
    return null;
  }

  window.__caliHybridRecall = function (brain, query, limit) {
    const nodes = (brain && brain.memory_core && brain.memory_core.nodes) || [];
    const edges = (brain && brain.memory_core && brain.memory_core.edges) || [];
    const lim = limit || 6;
    if (nodes.length <= lim) return nodes;
    const selected = new Map();
    nodes.filter((n) => n.key === "user.preferred_name" || n.type === "standing_rule").slice(0, 3).forEach((n) => selected.set(n.id, n));
    const qMap = buildNgramMap(query);
    const ranked = nodes.map((n) => {
      const hay = (n.key || "") + " " + (n.category || "") + " " + (n.value || "") + " " + (n.details || "") + " " + (n.triggers || []).join(" ");
      const semScore = sparseCosine(qMap, buildNgramMap(hay));
      return { n, s: semScore };
    }).sort((a, b) => b.s - a.s);
    const seeds = ranked.slice(0, 3);
    seeds.forEach((x) => selected.set(x.n.id, x.n));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const x of seeds) {
      for (const e of edges) {
        if (selected.size >= lim) break;
        const nb = e.source_id === x.n.id ? e.target_id : (e.target_id === x.n.id ? e.source_id : null);
        if (nb && byId.has(nb) && !selected.has(nb)) selected.set(nb, byId.get(nb));
      }
    }
    return Array.from(selected.values()).slice(0, lim);
  };

  // =========================================================================
  // 5. NIGHTLY "DREAM" MEMORY CONSOLIDATION & SEMANTIC INDEXING
  // =========================================================================
  B.runDreamConsolidation = async function (opts) {
    const o = opts || {};
    const brain = window.CaliVault.getBrain();
    if (!brain || !brain.memory_core) throw new Error("Unlock vault first.");
    const nodes = brain.memory_core.nodes || [];
    const edges = brain.memory_core.edges || [];
    const nowMs = Date.now();
    let expiredRemoved = 0, mergedDupes = 0, newLinks = 0, embeddedCount = 0;

    // 1. Prune expired temporary memories
    for (let i = nodes.length - 1; i >= 0; i--) {
      const exp = nodes[i] && nodes[i].expires_at;
      if (exp && new Date(exp).getTime() < nowMs) {
        nodes.splice(i, 1);
        expiredRemoved++;
      }
    }

    // 2. Deduplicate near-identical nodes (cosine >= 0.86) keeping the richer/newer entry
    const ngramCache = new Map();
    nodes.forEach((n) => ngramCache.set(n.id, buildNgramMap((n.value || "") + " " + (n.details || ""))));
    for (let i = 0; i < nodes.length; i++) {
      for (let j = nodes.length - 1; j > i; j--) {
        const a = nodes[i], b = nodes[j];
        if (a.category !== b.category) continue;
        const sim = sparseCosine(ngramCache.get(a.id), ngramCache.get(b.id));
        if (sim >= 0.86) {
          if ((b.details || "").length > (a.details || "").length) a.details = b.details;
          a.triggers = Array.from(new Set([...(a.triggers || []), ...(b.triggers || [])])).slice(0, 6);
          if (b.scope === "shared") a.scope = "shared";
          nodes.splice(j, 1);
          mergedDupes++;
        }
      }
    }

    // 3. Lazily embed up to 8 unembedded nodes via Gemini Embeddings when online
    if (navigator.onLine !== false && !o.offlineOnly) {
      for (const n of nodes) {
        if (embeddedCount >= 8) break;
        if (Array.isArray(n.vec) && n.vec.length === 64) continue;
        const v = await embedTextGemini(brain, (n.value || "") + " " + (n.details || ""));
        if (v) { n.vec = v; embeddedCount++; } else break;
      }
    }

    // 4. Link semantically related or orphaned nodes in the graph
    const validIds = new Set(nodes.map((n) => n.id));
    brain.memory_core.edges = edges.filter((e) => validIds.has(e.source_id) && validIds.has(e.target_id));
    const cleanEdges = brain.memory_core.edges;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const exists = cleanEdges.some((e) => (e.source_id === a.id && e.target_id === b.id) || (e.source_id === b.id && e.target_id === a.id));
        if (exists) continue;
        const vSim = (Array.isArray(a.vec) && Array.isArray(b.vec)) ? denseCosine(a.vec, b.vec) : 0;
        const tSim = sparseCosine(ngramCache.get(a.id), ngramCache.get(b.id));
        if (vSim >= 0.72 || tSim >= 0.42) {
          cleanEdges.push({ id: "edg_" + Math.random().toString(36).slice(2, 9), source_id: a.id, target_id: b.id, relation: "semantic_link" });
          newLinks++;
        }
      }
    }

    brain.self_model = brain.self_model || {};
    brain.self_model.last_dream_at = new Date().toISOString();
    brain.self_model.last_reflection = "Consolidated " + nodes.length + " nodes (" + mergedDupes + " merged, " + newLinks + " semantic links, " + embeddedCount + " vectors).";
    await window.CaliVault.seal();
    return { nodes: nodes.length, mergedDupes, expiredRemoved, newLinks, embeddedCount, at: brain.self_model.last_dream_at };
  };

  // =========================================================================
  // 6. GEOFENCE GPS FLOW TRIGGERS & WORKMANAGER WEB WATCHERS SYNC
  // =========================================================================
  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  B.evaluateGeofenceFlows = async function (lat, lon) {
    const brain = window.CaliVault.getBrain();
    if (!brain || !Array.isArray(brain.workspace.flows) || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const ran = [], now = Date.now();
    for (const f of brain.workspace.flows) {
      if (!f.enabled || f.triggerType !== "geofence") continue;
      if (f.lastRunAt && (now - new Date(f.lastRunAt).getTime()) < 15 * 60 * 1000) continue;
      const parts = String(f.triggerValue || "").split(",").map((x) => parseFloat(x.trim()));
      if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
      const radiusM = Number.isFinite(parts[2]) ? Math.max(50, parts[2]) : 200;
      const dist = haversineMeters(lat, lon, parts[0], parts[1]);
      if (dist <= radiusM) ran.push(await B.runCaliFlow(f.id));
    }
    return ran;
  };

  B.syncWatchersToWorkManager = async function () {
    const brain = window.CaliVault.getBrain();
    const { CaliNative } = getPlugins();
    if (!brain || !CaliNative || !CaliNative.syncWatchersWorker) return { ok: false };
    const enabled = Boolean(brain.workspace.watcherBgEnabled) && (brain.workspace.watchers || []).length > 0;
    const intervalMin = Number(brain.workspace.watcherIntervalMin) || 30;
    const compact = (brain.workspace.watchers || []).map((w) => ({
      id: w.id, name: w.name, url: w.url, keyword: w.keyword || "", lastSnapshot: w.lastSnapshot || ""
    }));
    return await CaliNative.syncWatchersWorker({ enabled, intervalMin, watchersJson: JSON.stringify(compact) });
  };

  B.pullBackgroundWatcherResults = async function () {
    const brain = window.CaliVault.getBrain();
    const { CaliNative } = getPlugins();
    if (!brain || !CaliNative || !CaliNative.consumeWatcherResults) return 0;
    try {
      const res = await CaliNative.consumeWatcherResults();
      const items = (res && Array.isArray(res.results)) ? res.results : [];
      let changedCount = 0;
      for (const r of items) {
        const w = (brain.workspace.watchers || []).find((x) => x.id === r.id);
        if (!w) continue;
        w.lastCheckedAt = new Date(r.checkedAt || Date.now()).toISOString();
        if (r.snapshot) w.lastSnapshot = r.snapshot;
        w.changed = Boolean(r.changed);
        w.lastDiffSummary = r.summary || w.lastDiffSummary;
        if (w.changed) { w.lastChangedAt = w.lastCheckedAt; changedCount++; }
      }
      if (items.length) await window.CaliVault.seal();
      return changedCount;
    } catch { return 0; }
  };

  // =========================================================================
  // 7. UPGRADE runChatTurn: STUDIO CODER INTERCEPT + LOCAL .GGUF OFFLINE LANE
  // =========================================================================
  const prevRunChatTurn = B.runChatTurn.bind(B);
  B.runChatTurn = async function (userMessage, opts) {
    const brain = window.CaliVault.getBrain();
    const msg = String(userMessage || "").trim();
    const localCfg = brain && brain.keys && brain.keys.localLlm;

    // A. Offline / Prefer-Local .gguf LLM routing
    if (brain && localCfg && localCfg.enabled && (localCfg.preferOffline || navigator.onLine === false)) {
      if (window.__caliThinkingEmit) window.__caliThinkingEmit("Asking Local .gguf LLM...");
      const mems = window.__caliHybridRecall ? window.__caliHybridRecall(brain, msg, 5) : [];
      const sys = "You are Cali running offline via a local .gguf LLM for " + (brain.profile.userName || "the user") + ". Be concise, helpful, and grounded. Memories: " + mems.map((m) => m.value).join("; ");
      const loc = await B.callLocalLlm(brain, sys, msg, { maxTokens: 1024 });
      return { response: { status: "ok", message: loc.text, suggested_replies: [] }, model: loc.model, usedFailover: false, keySlot: "LOCAL", executed: ["Local .gguf LLM"], stagedCount: 0 };
    }

    // B. Auto-route explicit UI/HTML/Web App coding requests to the 8192-token Studio Coder Engine
    const isCodeBuildRequest = !opts?.imageDataUrl && /\b(build|create|code|design|make|generate)\b[\s\S]{0,60}\b(html|web\s*app|dashboard|mockup|ui|canvas|calculator|game|widget|page|chart|visualization|svg)\b/i.test(msg);
    if (brain && isCodeBuildRequest) {
      const fmt = /\bsvg\b/i.test(msg) && !/\bhtml\b/i.test(msg) ? "svg" : "html";
      const r = await B.generateStudioArtifact({ spec: msg, format: fmt, title: msg.replace(/@[a-z0-9_-]+/ig, "").trim().slice(0, 44) || "Interactive App" });
      if (window.__caliOpenCanvas && r.artifact) setTimeout(() => window.__caliOpenCanvas(r.artifact.id), 180);
      return {
        response: {
          status: "ok",
          message: "Built **" + r.artifact.title + "** using Studio Coder (" + r.model + (r.skillName ? " • Skill: " + r.skillName : "") + ") and opened it in live Canvas Preview.",
          suggested_replies: ["Refine layout", "Add dark/light toggle", "Make it more interactive"]
        },
        model: r.model,
        usedFailover: false,
        keySlot: "CODER",
        executed: ["Studio Coder 8192t", r.polished ? "2-Pass Polish" : "Live Canvas"],
        stagedCount: 0
      };
    }

    return await prevRunChatTurn(userMessage, opts);
  };
})();
