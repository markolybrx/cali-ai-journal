(function () {
  "use strict";
  let poolIdx = 0;
  let greetingCache = { key: "", text: "", at: 0 };
  const recentTurns = [];
  const webMicroCache = new Map();
  const keyHealth = new Map();
  const activeWakeTimers = new Map();
  let researchListener = null;

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function uid(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 10);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function emitResearchUpdate() {
    if (typeof researchListener === "function") {
      try { researchListener(); } catch {}
    }
  }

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
    const e = getKeyEntry(key);
    const now = Date.now();
    e.timestamps = e.timestamps.filter((t) => now - t < 60000);
    e.timestamps.push(now);
    e.lastStatus = status;
    if (status === 429) {
      e.cooldownUntil = Math.max(e.cooldownUntil, now + Math.max(30, Number(retryAfterSec || 65)) * 1000);
    } else if (status === 503 || status >= 500) {
      e.cooldownUntil = Math.max(e.cooldownUntil, now + 22000);
    } else if (status >= 200 && status < 300) {
      // Proactive soft handoff if key exceeds 12 req/min on free tier
      if (e.timestamps.length >= 12) e.cooldownUntil = Math.max(e.cooldownUntil, now + 15000);
    }
  }

  function getKeyCooldownRemainingMs(key) {
    const e = getKeyEntry(key);
    return Math.max(0, e.cooldownUntil - Date.now());
  }

  function getAllKeys(brain, preferWorker) {
    const k0 = (brain && brain.keys && brain.keys.K0 ? brain.keys.K0 : "").trim();
    const pool = (brain && brain.keys && Array.isArray(brain.keys.pool)) ? brain.keys.pool.map((x) => String(x || "").trim()).filter(Boolean) : [];
    let ordered = [];
    if (preferWorker && pool.length > 0) {
      const start = poolIdx % pool.length;
      poolIdx++;
      ordered = [...pool.slice(start), ...pool.slice(0, start), k0];
    } else {
      ordered = [k0, ...pool];
    }
    const unique = Array.from(new Set(ordered.filter(Boolean)));
    // Prioritize keys that are NOT cooling down and have lowest recent RPM
    return unique.sort((a, b) => {
      const ca = getKeyCooldownRemainingMs(a);
      const cb = getKeyCooldownRemainingMs(b);
      if ((ca === 0) !== (cb === 0)) return ca === 0 ? -1 : 1;
      if (ca !== cb) return ca - cb;
      return getKeyEntry(a).timestamps.length - getKeyEntry(b).timestamps.length;
    });
  }

  function getSoonestKeyRefreshMs(brain) {
    const keys = getAllKeys(brain, true);
    if (!keys.length) return 60000;
    const waits = keys.map((k) => getKeyCooldownRemainingMs(k));
    const minWait = Math.min(...waits);
    return minWait > 0 ? minWait : 45000;
  }

  // ---------- DYNAMIC LIVE MODEL AUTO-DETECTION (ZERO HARDCODED MODELS) ----------
  function scoreFreeFriendlyChatModel(id) {
    const s = String(id || "").toLowerCase();
    let score = 0;
    if (s.includes("flash-lite")) score += 50;
    else if (s.includes("flash")) score += 40;
    else if (s.includes("gemma")) score += 30;
    else if (s.includes("pro")) score += 10;
    if (s.includes("latest")) score += 8;
    if (s.includes("exp") || s.includes("preview")) score -= 6;
    if (s.includes("thinking")) score -= 4;
    return score;
  }

  function scoreVoiceModel(id) {
    const s = String(id || "").toLowerCase();
    let score = 0;
    if (s.includes("live")) score += 50;
    if (s.includes("native-audio")) score += 35;
    if (s.includes("flash")) score += 20;
    if (s.includes("exp") || s.includes("preview")) score -= 5;
    return score;
  }

  function isFreeTierFriendly(id) {
    const s = String(id || "").toLowerCase();
    return s.includes("flash") || s.includes("lite") || s.includes("gemma") || s.includes("live");
  }

  async function fetchAvailableModels(brain, opts) {
    const o = opts || {};
    const keys = getAllKeys(brain, false);
    if (!keys.length) throw new Error("Add at least one API key (K0) before auto-detecting models.");
    let rawModels = null;
    let lastErr = null;
    for (const key of keys) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(key)}`, {
          headers: { "x-goog-api-key": key }
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => "");
          lastErr = new Error(`Models API HTTP ${res.status}${txt ? ": " + txt.slice(0, 120) : ""}`);
          continue;
        }
        const data = await res.json();
        if (Array.isArray(data && data.models)) { rawModels = data.models; break; }
      } catch (err) { lastErr = err; }
    }
    if (!rawModels) throw lastErr || new Error("Could not fetch models from your API key.");

    const chatList = [];
    const voiceList = [];
    const excludeChatRx = /embedding|imagen|veo|aqa|tts|native-audio|robotics|computer-use|bisociat|attribution/i;

    for (const m of rawModels) {
      const id = String(m.name || "").replace(/^models\//i, "").trim();
      if (!id) continue;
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
    mod.availableChat = chatList;
    mod.availableVoice = voiceList;
    mod.lastSyncedAt = new Date().toISOString();

    if (o.autoSelect !== false) {
      if (!mod.chatPrimary && chatList[0]) mod.chatPrimary = chatList[0].id;
      if (!mod.chatSecondary && chatList.length > 1) {
        const alt = chatList.find((x) => x.id !== mod.chatPrimary);
        if (alt) mod.chatSecondary = alt.id;
      }
      if (!mod.voicePrimary && voiceList[0]) mod.voicePrimary = voiceList[0].id;
      if (!mod.voiceSecondary && voiceList.length > 1) {
        const altV = voiceList.find((x) => x.id !== mod.voicePrimary);
        if (altV) mod.voiceSecondary = altV.id;
      }
    }
    await window.CaliVault.seal();
    return { chat: chatList, voice: voiceList, models: mod };
  }

  async function getChatModelCandidates(brain) {
    const mod = brain.profile.models || {};
    let list = [mod.chatPrimary, mod.chatSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    if (list.length === 0) {
      await fetchAvailableModels(brain, { freeOnly: true, autoSelect: true });
      list = [brain.profile.models.chatPrimary, brain.profile.models.chatSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    }
    if (list.length === 0) throw new Error("No Chat model configured. Open Settings -> Brain -> Detect Free.");
    return Array.from(new Set(list));
  }

  async function getVoiceCandidates(brain) {
    const mod = brain.profile.models || {};
    let models = [mod.voicePrimary, mod.voiceSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    if (models.length === 0) {
      await fetchAvailableModels(brain, { freeOnly: true, autoSelect: true });
      models = [brain.profile.models.voicePrimary, brain.profile.models.voiceSecondary].map((x) => String(x || "").trim()).filter(Boolean);
    }
    const keys = getAllKeys(brain, false);
    if (!keys.length) throw new Error("Add your API key (K0) in Settings first.");
    if (!models.length) throw new Error("No Live Voice model detected. Open Settings -> Brain -> Detect Free.");
    const combos = [];
    for (let mi = 0; mi < models.length; mi++) {
      for (let ki = 0; ki < keys.length; ki++) {
        combos.push({ model: models[mi], key: keys[ki], isFailover: mi > 0 || ki > 0, keySlot: ki === 0 ? "K0" : `K${ki}` });
      }
    }
    return combos;
  }

  // ---------- 2-LAYER MULTI-KEY + MODEL FAILOVER WITH QUOTA HANDOFF ----------
  async function callGeminiWithFailover(brain, sysPrompt, payloadObj, imgDataUrl, opts) {
    const o = opts || {};
    const keys = getAllKeys(brain, Boolean(o.preferWorker));
    if (!keys.length) throw new Error("Add your API key (K0) in Settings first.");
    const models = await getChatModelCandidates(brain);

    const parts = [{ text: typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj) }];
    if (imgDataUrl) {
      const m = String(imgDataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }

    const genCfg = o.plainText
      ? { temperature: o.temperature ?? 0.72, maxOutputTokens: o.maxTokens || 100 }
      : { temperature: o.temperature ?? 0.42, maxOutputTokens: o.maxTokens || 2048, responseMimeType: "application/json" };

    let lastErrorMsg = "No response from Gemini API.";
    let quotaExhausted = true;

    for (let mIdx = 0; mIdx < models.length; mIdx++) {
      const model = models[mIdx];
      for (let kIdx = 0; kIdx < keys.length; kIdx++) {
        const apiKey = keys[kIdx];
        if (o.skipCoolingKeys && getKeyCooldownRemainingMs(apiKey) > 0) continue;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const ctrl = new AbortController();
        const timeoutMs = o.timeoutMs || 28000;
        const tm = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const bodyObj = { contents: [{ role: "user", parts }], generationConfig: genCfg };
          if (sysPrompt) bodyObj.systemInstruction = { parts: [{ text: sysPrompt }] };
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify(bodyObj),
            signal: ctrl.signal
          });
          clearTimeout(tm);
          if (!res.ok) {
            const retryAfter = res.headers.get("retry-after");
            recordKeyHit(apiKey, res.status, retryAfter);
            const errTxt = await res.text().catch(() => "");
            lastErrorMsg = `${model} (HTTP ${res.status}): ${errTxt.slice(0, 120)}`;
            if (res.status !== 429 && res.status !== 503 && res.status < 500) quotaExhausted = false;
            if (res.status === 404 || res.status === 400) break;
            await sleep(220);
            continue;
          }
          recordKeyHit(apiKey, 200);
          const data = await res.json();
          const raw = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          if (!raw) { lastErrorMsg = `${model} returned empty output.`; continue; }
          const parsed = o.plainText
            ? raw.replace(/^["']|["']$/g, "").trim()
            : JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim());
          return { data: parsed, model, usedFailover: mIdx > 0 || kIdx > 0, keySlot: kIdx === 0 ? "K0" : `K${kIdx}` };
        } catch (err) {
          clearTimeout(tm);
          lastErrorMsg = `${model}: ${err && err.message ? err.message : "Network/Timeout"}`;
          await sleep(180);
        }
      }
    }
    const outErr = new Error(`All configured models & keys paused (${lastErrorMsg})`);
    outErr.isQuotaOrCapacity = quotaExhausted;
    throw outErr;
  }

  // ---------- SMART AI HOME SCREEN WIDGET & LIVE RESEARCH PROGRESS SYNC ----------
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
      const doneCnt = (activeJob.sub_questions || []).filter((q) => q.done).length;
      const totCnt = Math.max(1, (activeJob.sub_questions || []).length);
      subline = activeJob.status === "WAITING_FOR_KEY_REFRESH"
        ? `Research paused (${doneCnt}/${totCnt}) • Auto-waking on key refresh`
        : `Deep Research ${doneCnt}/${totCnt} • Multi-key active`;
    } else if (pending > 0) {
      subline = `${pending} pending decision${pending > 1 ? "s" : ""} waiting`;
    } else if (openTasks.length > 0) {
      subline = `Next: ${String(openTasks[0].text).slice(0, 42)}`;
    }
    try {
      await CaliNative.updateWidget({
        greeting: String(greeting).slice(0, 90),
        subline: String(subline).slice(0, 80),
        pendingCount: pending,
        quietMode: Boolean(brain.profile.prefs && brain.profile.prefs.quietHours),
        researchActive: Boolean(activeJob)
      });
    } catch {}
  }

  async function updateResearchNotificationNative(title, body, progress, max, done) {
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.updateResearchNotification) {
      try { await CaliNative.updateResearchNotification({ title, body, progress, max, done: Boolean(done) }); } catch {}
    }
  }

  // ---------- WEB SEARCH & PRIMARY-SOURCE WEBPAGE VERIFICATION (WITH MICRO-CACHE) ----------
  function decodeHtmlEntities(s) {
    return String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
  }

  function stripHtmlToText(html) {
    return decodeHtmlEntities(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
  }

  async function performWebSearch(query) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return { ok: false, error: "Empty query" };
    const cacheKey = "s:" + cleanQ.toLowerCase();
    const cached = webMicroCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.val;
    try {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
      const { CapacitorHttp } = getPlugins();
      let html = "";
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } });
        html = String(res.data || "");
      } else { html = await (await fetch(url)).text(); }
      const results = [];
      const titleRx = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snipRx = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\//gi;
      const titles = [], snips = [];
      let m;
      while ((m = titleRx.exec(html)) && titles.length < 5) {
        let href = decodeHtmlEntities(m[1] || "");
        const uddg = href.match(/[?&]uddg=([^&]+)/);
        if (uddg && uddg[1]) { try { href = decodeURIComponent(uddg[1]); } catch {} }
        const title = stripHtmlToText(m[2] || "");
        if (title && href) titles.push({ title, url: href });
      }
      while ((m = snipRx.exec(html)) && snips.length < 5) snips.push(stripHtmlToText(m[1] || ""));
      for (let i = 0; i < titles.length; i++) results.push({ title: titles[i].title, url: titles[i].url, snippet: snips[i] || "" });
      const val = { ok: true, query: cleanQ, results };
      webMicroCache.set(cacheKey, { at: Date.now(), val });
      return val;
    } catch (err) { return { ok: false, query: cleanQ, error: err.message }; }
  }

  async function fetchWebpageText(targetUrl) {
    const rawUrl = String(targetUrl || "").trim();
    if (!/^https?:\/\//i.test(rawUrl)) return { ok: false, error: "Invalid URL" };
    const cacheKey = "p:" + rawUrl;
    const cached = webMicroCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 20 * 60 * 1000) return cached.val;
    try {
      const { CapacitorHttp } = getPlugins();
      let html = "";
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url: rawUrl, connectTimeout: 6000, readTimeout: 6000, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } });
        html = String(res.data || "");
      } else {
        const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 6000);
        const res = await fetch(rawUrl, { signal: ctrl.signal }); clearTimeout(tm);
        html = await res.text();
      }
      const val = { ok: true, url: rawUrl, excerpt: stripHtmlToText(html).slice(0, 2600) };
      webMicroCache.set(cacheKey, { at: Date.now(), val });
      return val;
    } catch (err) { return { ok: false, url: rawUrl, error: err.message }; }
  }

  // ---------- GOOGLE-GEMINI/DEMOLAB MULTI-AGENT DEEP RESEARCH ENGINE ----------
  function renderResearchCheckpointMd(job) {
    const lines = [
      `# Deep Research: ${job.topic}`,
      ``,
      `- **Status:** ${job.status}`,
      `- **Started:** ${job.created_at}`,
      `- **Updated:** ${job.updated_at}`,
      job.resume_after ? `- **Auto-Wake Resume After:** ${job.resume_after}` : "",
      ``,
      `## Sub-Questions Checklist`,
      ...(job.sub_questions || []).map((q, idx) => `- [${q.done ? "x" : " "}] **Q${idx + 1}:** ${q.question}${q.done && q.key_slot ? ` *(via ${q.key_slot})*` : ""}`),
      ``
    ].filter((x) => x !== null);
    if (job.final_report) {
      lines.push("## Synthesized Report", "", job.final_report, "");
    } else {
      lines.push("## Verified Evidence & Primary-Source Notes", "");
      for (const q of (job.sub_questions || [])) {
        if (!q.done) continue;
        lines.push(`### ${q.question}`, q.findings || "(No verified facts found)", "");
        if (Array.isArray(q.sources) && q.sources.length) {
          lines.push("**Sources:** " + q.sources.map((s) => `[${s.title || s.url}](${s.url})`).join(" • "), "");
        }
      }
      if (job.notes) lines.push("## Resume State", job.notes, "");
    }
    return lines.join("\n");
  }

  async function persistResearchCheckpoint(brain, job) {
    job.updated_at = new Date().toISOString();
    const md = renderResearchCheckpointMd(job);
    const slug = String(job.topic || "research").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "topic";
    const art = await createOrUpdateArtifact(brain, {
      id: job.artifact_id || null,
      title: `Research: ${job.topic}`,
      filename: `research-${slug}.md`,
      format: "md",
      content: md
    });
    job.artifact_id = art.id;
    // Also write dedicated .md reference file into Documents/Cali/Research/ for background resumption
    const { Filesystem } = getPlugins();
    if (Filesystem && Filesystem.writeFile) {
      try {
        await Filesystem.writeFile({ path: `Cali/Research/research-${slug}.md`, data: md, directory: "DOCUMENTS", encoding: "utf8", recursive: true });
      } catch {}
    }
    await window.CaliVault.seal();
    await syncHomeWidget(brain);
    emitResearchUpdate();
  }

  function scheduleAutoWakeForJob(jobId, delayMs) {
    const safeDelay = Math.max(15000, Math.min(delayMs || 65000, 15 * 60 * 1000));
    if (activeWakeTimers.has(jobId)) clearTimeout(activeWakeTimers.get(jobId));
    const tm = setTimeout(() => {
      activeWakeTimers.delete(jobId);
      if (window.CaliVault.isUnlocked()) runDeepResearchJob(jobId).catch(() => {});
    }, safeDelay);
    activeWakeTimers.set(jobId, tm);
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.scheduleResearchWake) {
      try { CaliNative.scheduleResearchWake({ delayMs: safeDelay, jobId }); } catch {}
    }
  }

  async function runDeepResearchJob(jobId) {
    const brain = window.CaliVault.getBrain();
    if (!brain) return null;
    const job = (brain.workspace.research_jobs || []).find((j) => j.id === jobId);
    if (!job || job.status === "COMPLETED" || job.status === "CANCELED") return job;
    if (job._running) return job;
    job._running = true;
    job.status = "IN_PROGRESS";
    job.resume_after = null;
    await persistResearchCheckpoint(brain, job);

    try {
      // STEP 1: Decompose topic into 3-5 non-overlapping sub-questions (demolab pattern)
      if (!Array.isArray(job.sub_questions) || job.sub_questions.length === 0) {
        await updateResearchNotificationNative("Cali Deep Research", `Planning sub-questions for "${job.topic}"...`, 1, 6, false);
        const planPrompt = "You are a Google demolab Deep Research Planner. Split the user topic into 3 to 4 crisp, non-overlapping, searchable sub-questions that require primary-source verification. Return ONLY JSON: {\"sub_questions\":[{\"question\":\"...\",\"search_query\":\"...\"}]}.";
        const planOut = await callGeminiWithFailover(brain, planPrompt, { topic: job.topic, today: getLocalTimeContext().local_date }, null, { preferWorker: true, maxTokens: 700, timeoutMs: 22000 });
        const rawQs = Array.isArray(planOut.data && planOut.data.sub_questions) ? planOut.data.sub_questions.slice(0, 4) : [{ question: job.topic, search_query: job.topic }];
        job.sub_questions = rawQs.map((q) => ({
          id: uid("sq"),
          question: String(q.question || job.topic).trim(),
          search_query: String(q.search_query || q.question || job.topic).trim(),
          done: false, findings: "", sources: [], key_slot: ""
        }));
        await persistResearchCheckpoint(brain, job);
      }

      // STEP 2: Execute pending sub-questions in parallel across available keys (with primary-source page reads + straggler guard)
      const totalSteps = job.sub_questions.length + 2;
      const pendingQs = job.sub_questions.filter((q) => !q.done);
      const keyCount = Math.max(1, getAllKeys(brain, true).length);
      const batchSize = Math.min(keyCount, pendingQs.length, 3);

      for (let i = 0; i < pendingQs.length; i += batchSize) {
        if (job.status === "CANCELED") { job._running = false; return job; }
        const slice = pendingQs.slice(i, i + batchSize);
        const completedCount = job.sub_questions.filter((q) => q.done).length;
        await updateResearchNotificationNative("Cali Deep Research", `Verifying sources (${completedCount}/${job.sub_questions.length}): ${job.topic}`, completedCount + 1, totalSteps, false);

        const outcomes = await Promise.allSettled(slice.map(async (sq) => {
          const searchRes = await performWebSearch(sq.search_query);
          const topResults = (searchRes.results || []).slice(0, 2);
          // Primary-source verification with 6s straggler timeout
          const pages = await Promise.allSettled(topResults.map((r) => fetchWebpageText(r.url)));
          const evidence = topResults.map((r, idx) => ({
            title: r.title, url: r.url, snippet: r.snippet,
            primary_excerpt: pages[idx].status === "fulfilled" && pages[idx].value.ok ? pages[idx].value.excerpt.slice(0, 1400) : ""
          }));
          const subPrompt = "You are a demolab Deep Research Sub-Agent. Extract ONLY verified facts, exact dates, numbers, and source-grounded findings answering the sub-question. Flag uncertainties clearly. Return ONLY JSON: {\"findings\":\"concise verified bullet points with exact figures\",\"verified_urls\":[{\"title\":\"...\",\"url\":\"...\"}]}.";
          const out = await callGeminiWithFailover(brain, subPrompt, { sub_question: sq.question, evidence }, null, { preferWorker: true, skipCoolingKeys: true, maxTokens: 900, timeoutMs: 24000 });
          sq.findings = String((out.data && out.data.findings) || "").trim();
          sq.sources = Array.isArray(out.data && out.data.verified_urls) && out.data.verified_urls.length ? out.data.verified_urls : topResults.map((r) => ({ title: r.title, url: r.url }));
          sq.key_slot = `${out.keySlot}/${out.model}`;
          sq.done = true;
        }));

        await persistResearchCheckpoint(brain, job);
        const quotaHit = outcomes.find((r) => r.status === "rejected");
        if (quotaHit && job.sub_questions.some((q) => !q.done)) {
          const waitMs = getSoonestKeyRefreshMs(brain);
          job.status = "WAITING_FOR_KEY_REFRESH";
          job.resume_after = new Date(Date.now() + waitMs).toISOString();
          job.notes = `Paused cleanly after API quota/capacity limit. Auto-wake scheduled in ${Math.round(waitMs / 1000)}s to continue from this Markdown checkpoint.`;
          await persistResearchCheckpoint(brain, job);
          await updateResearchNotificationNative("Cali Research Ongoing", `Waiting for API key refresh — will auto-resume "${job.topic}" shortly.`, job.sub_questions.filter((q) => q.done).length + 1, totalSteps, false);
          scheduleAutoWakeForJob(job.id, waitMs);
          job._running = false;
          return job;
        }
      }

      // STEP 3: Final demolab Synthesis (2-sentence summary + inline clickable links + Unresolved section)
      await updateResearchNotificationNative("Cali Deep Research", `Synthesizing cited report: ${job.topic}`, totalSteps - 1, totalSteps, false);
      const synthPrompt = [
        "You are a Google demolab Deep Research Synthesizer writing a publication-grade Markdown report.",
        "Required structure:",
        "1. Start with a crisp **2-sentence Executive Summary**.",
        "2. Organize verified findings under clear Markdown headings with inline clickable source links `[Source](url)`.",
        "3. End with an **## Unresolved & Limitations** section noting any conflicting figures or unverified claims.",
        "Return ONLY JSON: {\"report_markdown\":\"...\",\"short_summary\":\"1 sentence push-notification summary\"}."
      ].join(" ");
      const synthOut = await callGeminiWithFailover(brain, synthPrompt, {
        topic: job.topic,
        checkpoint_reference_md: renderResearchCheckpointMd(job),
        verified_sub_questions: job.sub_questions
      }, null, { preferWorker: true, maxTokens: 3200, timeoutMs: 32000 });

      job.final_report = String((synthOut.data && synthOut.data.report_markdown) || renderResearchCheckpointMd(job)).trim();
      job.summary = String((synthOut.data && synthOut.data.short_summary) || `Completed deep research report on ${job.topic}.`).trim();
      job.status = "COMPLETED";
      job.resume_after = null;
      await persistResearchCheckpoint(brain, job);
      await updateResearchNotificationNative("Deep Research Ready", `${job.topic}: ${job.summary}`, totalSteps, totalSteps, true);
      job._running = false;
      return job;
    } catch (err) {
      const waitMs = getSoonestKeyRefreshMs(brain);
      job.status = "WAITING_FOR_KEY_REFRESH";
      job.resume_after = new Date(Date.now() + waitMs).toISOString();
      job.notes = `Background failover triggered (${err.message}). Auto-waking in ${Math.round(waitMs / 1000)}s to continue from .md checkpoint.`;
      await persistResearchCheckpoint(brain, job);
      await updateResearchNotificationNative("Cali Research Ongoing", `Key refresh pending — will notify when "${job.topic}" finishes.`, 1, 5, false);
      scheduleAutoWakeForJob(job.id, waitMs);
      job._running = false;
      return job;
    }
  }

  async function startDeepResearch(topic) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock vault first.");
    const clean = String(topic || "").trim();
    if (!clean) throw new Error("Enter a research topic.");
    const job = {
      id: uid("res"),
      topic: clean,
      status: "IN_PROGRESS",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      resume_after: null,
      artifact_id: null,
      sub_questions: [],
      final_report: "",
      summary: "",
      notes: ""
    };
    brain.workspace.research_jobs.unshift(job);
    brain.workspace.research_jobs = brain.workspace.research_jobs.slice(0, 15);
    await persistResearchCheckpoint(brain, job);
    // Run asynchronously in the background without blocking Chat/UI
    setTimeout(() => { runDeepResearchJob(job.id).catch(() => {}); }, 80);
    return job;
  }

  async function resumePendingResearch() {
    const brain = window.CaliVault.getBrain();
    if (!brain) return;
    const jobs = (brain.workspace.research_jobs || []).filter((j) => j.status === "IN_PROGRESS" || j.status === "WAITING_FOR_KEY_REFRESH");
    for (const j of jobs) {
      const waitMs = j.resume_after ? (new Date(j.resume_after).getTime() - Date.now()) : 0;
      if (waitMs > 2000) scheduleAutoWakeForJob(j.id, waitMs);
      else setTimeout(() => { runDeepResearchJob(j.id).catch(() => {}); }, 250);
    }
  }

  // ---------- NATIVE WI-FI, LAN, GPS, TELEMETRY & SPEEDTEST ----------
  async function getWifiAndLanInfo(runScan) {
    const { CaliLan, Network } = getPlugins();
    let wifi = { connected: navigator.onLine !== false, ssid: null, ip: null, gateway: null, linkSpeedMbps: null, rssiDbm: null, frequencyMhz: null, subnet: null, note: null };
    let devices = [];
    if (CaliLan && CaliLan.getWifiInfo) {
      try { const w = await CaliLan.getWifiInfo(); if (w) wifi = { ...wifi, ...w }; } catch (err) { wifi.note = err && err.message ? err.message : "Wi-Fi probe error"; }
      if (runScan && CaliLan.scanLan) {
        try { const s = await CaliLan.scanLan({ timeoutMs: 2400 }); if (s && Array.isArray(s.devices)) devices = s.devices; } catch {}
      }
      return { ok: true, nativePlugin: true, wifi, devices };
    }
    try { if (Network && Network.getStatus) { const n = await Network.getStatus(); wifi.connected = Boolean(n.connected); } } catch {}
    return { ok: false, nativePlugin: false, wifi, devices };
  }

  async function wakeLanDevice(macAddress, broadcastIp) {
    const { CaliLan } = getPlugins();
    if (!CaliLan || !CaliLan.wakeOnLan) return { ok: false, error: "Native Wake-on-LAN requires installed Android APK." };
    try { return await CaliLan.wakeOnLan({ mac: String(macAddress || "").trim(), broadcast: broadcastIp || "255.255.255.255" }); } catch (err) { return { ok: false, error: err && err.message ? err.message : "Wake-on-LAN failed" }; }
  }

  async function reverseGeocodeCoords(lat, lon) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=16&addressdetails=1`;
      const { CapacitorHttp } = getPlugins();
      let data = null;
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "CaliCompanion/0.10.0 (cali.dev)", "Accept-Language": "en" } });
        data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      } else { const res = await fetch(url, { headers: { "Accept-Language": "en" } }); if (res.ok) data = await res.json(); }
      if (!data) return null;
      const a = data.address || {};
      const area = a.neighbourhood || a.suburb || a.quarter || a.village || a.road || "";
      const city = a.city || a.town || a.municipality || a.county || a.state || "";
      const shortLabel = [area, city].filter(Boolean).join(", ") || String(data.display_name || "").split(",").slice(0, 2).join(",").trim();
      return { label: shortLabel || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, exact_address: String(data.display_name || shortLabel || "").trim() };
    } catch { return null; }
  }

  async function getNativeLocation(brain, requestPerm) {
    const { Geolocation } = getPlugins();
    let lat = null, lon = null, accuracy = null;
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
    const geo = await reverseGeocodeCoords(lat, lon);
    const locObj = { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), accuracy_m: accuracy, label: (geo && geo.label) || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, exact_address: (geo && geo.exact_address) || "", source: "gps", updated_at: new Date().toISOString() };
    if (brain && brain.profile) { brain.profile.location = locObj; await window.CaliVault.seal(); }
    return { ok: true, location: locObj };
  }

  async function getNativeTelemetry() {
    const out = { batteryPct: null, isCharging: false, networkConnected: navigator.onLine !== false, connectionType: "unknown", wifiSsid: null, localIp: null, linkSpeedMbps: null, updatedAt: new Date().toISOString() };
    const { Device, Network, CaliLan } = getPlugins();
    try {
      if (Device && Device.getBatteryInfo) { const b = await Device.getBatteryInfo(); if (typeof b.batteryLevel === "number") out.batteryPct = Math.round(b.batteryLevel * 100); out.isCharging = Boolean(b.isCharging); }
      else if (navigator.getBattery) { const b = await navigator.getBattery(); out.batteryPct = Math.round(b.level * 100); out.isCharging = Boolean(b.charging); }
    } catch {}
    try { if (Network && Network.getStatus) { const n = await Network.getStatus(); out.networkConnected = Boolean(n.connected); out.connectionType = n.connectionType || "unknown"; } } catch {}
    try { if (CaliLan && CaliLan.getWifiInfo) { const w = await CaliLan.getWifiInfo(); if (w) { if (w.ssid) out.wifiSsid = w.ssid; if (w.ip) out.localIp = w.ip; if (w.linkSpeedMbps) out.linkSpeedMbps = w.linkSpeedMbps; } } } catch {}
    return out;
  }

  async function hapticTap() {
    try {
      const b = window.CaliVault && window.CaliVault.getBrain();
      if (b && b.profile && b.profile.prefs && b.profile.prefs.haptics === false) return;
      const { Haptics } = getPlugins();
      if (Haptics && Haptics.impact) await Haptics.impact({ style: "LIGHT" });
      else if (navigator.vibrate) navigator.vibrate(14);
    } catch {}
  }

  async function copyToClipboardNative(text) {
    const str = String(text ?? "");
    const { Clipboard } = getPlugins();
    try {
      if (Clipboard && Clipboard.write) { await Clipboard.write({ string: str }); return true; }
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(str); return true; }
    } catch {}
    return false;
  }

  async function readClipboardNative() {
    try {
      const { Clipboard } = getPlugins();
      if (Clipboard && Clipboard.read) { const r = await Clipboard.read(); return r && r.value ? String(r.value).slice(0, 1500) : null; }
      if (navigator.clipboard && navigator.clipboard.readText) return (await navigator.clipboard.readText()).slice(0, 1500);
    } catch {}
    return null;
  }

  async function openUrlNative(rawUrl) {
    let url = String(rawUrl || "").trim();
    if (!url) return { ok: false, error: "Missing URL" };
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try {
      const { Browser } = getPlugins();
      if (Browser && Browser.open) { await Browser.open({ url }); return { ok: true, opened: url, via: "native_browser" }; }
      window.open(url, "_blank", "noopener,noreferrer");
      return { ok: true, opened: url, via: "window_open" };
    } catch (err) { try { window.open(url, "_blank"); } catch {} return { ok: false, opened: url, error: err.message }; }
  }

  async function runSpeedTest(openFastCom) {
    if (openFastCom) await openUrlNative("https://fast.com");
    try {
      const pings = [];
      for (let i = 0; i < 3; i++) { const t0 = performance.now(); await fetch(`https://speed.cloudflare.com/__down?bytes=1&r=${Date.now()}_${i}`, { cache: "no-store" }); pings.push(performance.now() - t0); }
      const latencyMs = Math.round(Math.min(...pings));
      await fetch(`https://speed.cloudflare.com/__down?bytes=1000000&w=${Date.now()}`, { cache: "no-store" }).then((r) => r.arrayBuffer());
      const streams = 4, chunkBytes = 10000000, ctrl = new AbortController(), maxTimer = setTimeout(() => ctrl.abort(), 6500);
      let totalBytes = 0; const start = performance.now();
      await Promise.allSettled(Array.from({ length: streams }, async (_, idx) => {
        const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${chunkBytes}&s=${Date.now()}_${idx}`, { cache: "no-store", signal: ctrl.signal });
        if (res.body && res.body.getReader) { const rdr = res.body.getReader(); while (true) { const { done, value } = await rdr.read(); if (done) break; totalBytes += value.byteLength; } }
        else { totalBytes += (await res.arrayBuffer()).byteLength; }
      }));
      clearTimeout(maxTimer);
      const sec = Math.max(0.15, (performance.now() - start) / 1000);
      return { ok: totalBytes > 0, download_mbps: Number(((totalBytes * 8) / sec / 1000000).toFixed(1)), latency_ms: latencyMs, transferred_mb: Number((totalBytes / 1048576).toFixed(1)), streams, opened_fast_com: Boolean(openFastCom) };
    } catch (err) {
      if (!openFastCom) await openUrlNative("https://fast.com");
      return { ok: false, opened_fast_com: true, error: err && err.message ? err.message : "Speedtest failed" };
    }
  }

  // ---------- ARTIFACTS STUDIO + IN-ARTIFACT CO-PILOT ----------
  function sanitizeFilename(name, ext) {
    const base = String(name || "untitled").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "artifact";
    const cleanExt = String(ext || "md").replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "md";
    return base.toLowerCase().endsWith("." + cleanExt) ? base : `${base}.${cleanExt}`;
  }

  async function createOrUpdateArtifact(brain, input) {
    const list = brain.workspace.artifacts;
    const now = new Date().toISOString();
    const title = String(input.title || input.filename || "Untitled Artifact").trim();
    const format = String(input.format || (title.includes(".") ? title.split(".").pop() : "md")).toLowerCase().replace(/[^a-z0-9]/g, "") || "md";
    const mime = String(input.mime || (format === "json" ? "application/json" : format === "csv" ? "text/csv" : format === "html" ? "text/html" : format === "md" ? "text/markdown" : format.startsWith("image") ? format : "text/plain"));
    const isImage = mime.startsWith("image/") || String(input.content || "").startsWith("data:image/");
    const content = String(input.content ?? "");
    let art = input.id ? list.find((a) => a.id === input.id) : list.find((a) => a.title.toLowerCase() === title.toLowerCase());
    if (art) {
      art.title = title; art.format = format; art.mime = mime; art.is_image = isImage; art.content = content; art.updated_at = now;
      if (input.filename) art.filename = input.filename;
    } else {
      art = { id: uid("art"), title, filename: input.filename || sanitizeFilename(title, isImage ? "jpg" : format), format, mime, is_image: isImage, content, created_at: now, updated_at: now };
      list.unshift(art);
    }
    await window.CaliVault.seal();
    return art;
  }

  async function exportArtifactToDevice(art) {
    if (!art) throw new Error("Artifact not found.");
    const fname = sanitizeFilename(art.filename || art.title, art.is_image ? "jpg" : art.format);
    const { Filesystem, Share } = getPlugins();
    if (Filesystem && Filesystem.writeFile) {
      let data = art.content, encoding = "utf8";
      if (art.is_image && data.includes(",")) { data = data.split(",")[1]; encoding = undefined; }
      const relPath = `Cali/Artifacts/${fname}`;
      const writeOpts = { path: relPath, data, directory: "DOCUMENTS", recursive: true };
      if (encoding) writeOpts.encoding = encoding;
      const res = await Filesystem.writeFile(writeOpts);
      if (Share && Share.share && res && res.uri) { try { await Share.share({ title: art.title, url: res.uri, dialogTitle: "Export Artifact" }); } catch {} }
      return { ok: true, path: `Documents/${relPath}` };
    }
    const blob = art.is_image ? await (await fetch(art.content)).blob() : new Blob([art.content], { type: art.mime || "text/plain" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fname; a.click();
    return { ok: true, path: `Downloads/${fname}` };
  }

  async function editArtifactWithCali(artifactId, instruction) {
    const brain = window.CaliVault.getBrain();
    if (!brain) throw new Error("Unlock your encrypted vault first.");
    const art = (brain.workspace.artifacts || []).find((x) => x.id === artifactId);
    if (!art) throw new Error("Artifact not found.");
    const cleanInst = String(instruction || "").trim();
    if (!cleanInst) throw new Error("Enter an instruction for Cali.");
    let webResults = null;
    if (/\b(latest|today|current|news|recent|search|look up|update with|headlines|price|weather)\b/i.test(cleanInst)) {
      webResults = await performWebSearch(`${art.title} ${cleanInst}`.slice(0, 120));
    }
    // Static-first system prompt for 90% Gemini implicit prefix caching
    const sysPrompt = "You are Cali acting as a live co-editor inside Artifacts Studio. Return ONLY valid JSON: {\"reply\":\"short explanation\",\"updated\":true,\"title\":\"...\",\"content\":\"FULL complete updated file content — never truncate\",\"lesson\":\"optional short takeaway\"}. If the user only asks a question without edits, set updated:false.";
    const payload = {
      artifact: { title: art.title, format: art.format, is_image: art.is_image, content: art.is_image ? "[Image artifact]" : art.content },
      self_model: brain.self_model,
      web_results: webResults,
      local_clock: getLocalTimeContext(),
      instruction: cleanInst
    };
    const out = await callGeminiWithFailover(brain, sysPrompt, payload, art.is_image ? art.content : null, { maxTokens: 4096 });
    const res = out.data || {};
    if (res.updated && !art.is_image && typeof res.content === "string" && res.content.trim()) {
      art.content = res.content;
      if (typeof res.title === "string" && res.title.trim()) art.title = res.title.trim();
      art.updated_at = new Date().toISOString();
    }
    if (typeof res.lesson === "string" && res.lesson.trim()) applySelfLearning(brain, { lesson: res.lesson.trim() });
    await window.CaliVault.seal();
    return { artifact: art, reply: res.reply || (res.updated ? "Artifact updated." : "Reviewed."), updated: Boolean(res.updated), model: out.model, usedFailover: out.usedFailover };
  }

  async function compressImageDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1080; let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) { const r = Math.min(maxDim / w, maxDim / h); w = Math.round(w * r); h = Math.round(h * r); }
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL("image/jpeg", 0.8));
        } catch { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function decodeWmo(code, wind) {
    if (code >= 95 || wind >= 55) return { label: "Thunderstorm", storm: true };
    if (code >= 80) return { label: "Rain Showers", storm: false };
    if (code >= 61) return { label: "Rainy", storm: false };
    if (code >= 51) return { label: "Light Drizzle", storm: false };
    if (code === 3) return { label: "Overcast", storm: false };
    if (code === 2) return { label: "Partly Cloudy", storm: false };
    if (code === 1) return { label: "Mostly Clear", storm: false };
    return { label: "Clear", storm: false };
  }

  async function fetchWeatherAndCalamity(loc) {
    const lat = loc && loc.lat ? loc.lat : 14.6760, lon = loc && loc.lon ? loc.lon : 121.0437, label = loc && loc.label ? loc.label : "Quezon City";
    const hotlines = ["Emergency: 911", "NDRRMC: (02) 8911-5061", "Red Cross: 143", "QC Helpline: 122"];
    let weather = { status: "Partly Cloudy", temp: 29, rainProb: 20, location: label, storm: false };
    let calamity = { active: false, headline: "", guidelines: [], hotlines };
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&hourly=precipitation_probability&forecast_days=1&timezone=auto`);
      if (r.ok) {
        const d = await r.json(), wind = Math.round(Number(d.current?.wind_speed_10m ?? 10)), dec = decodeWmo(Number(d.current?.weather_code ?? 2), wind);
        const probs = Array.isArray(d.hourly?.precipitation_probability) ? d.hourly.precipitation_probability.slice(0, 6) : [20];
        weather = { status: dec.label, temp: Math.round(Number(d.current?.temperature_2m ?? 29)), rainProb: Math.max(...probs), location: label, storm: dec.storm || wind >= 50 };
      }
    } catch {}
    try {
      const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
      const qr = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${encodeURIComponent(since)}&latitude=${lat}&longitude=${lon}&maxradiuskm=250&minmagnitude=4.2`);
      if (qr.ok) {
        const qd = await qr.json(), feat = Array.isArray(qd.features) && qd.features[0];
        if (feat && Number(feat.properties?.mag) >= 4.2) {
          calamity = { active: true, headline: `M${Number(feat.properties.mag).toFixed(1)} Earthquake • ${feat.properties.place || "Nearby"}`, guidelines: ["Drop, Cover, and Hold On during aftershocks.", "Check utilities and keep power banks charged."], hotlines };
        }
      }
    } catch {}
    if (!calamity.active && (weather.storm || weather.rainProb >= 80)) {
      calamity = { active: true, headline: weather.storm ? `Storm Advisory • ${label}` : `Heavy Rain (${weather.rainProb}%) • ${label}`, guidelines: ["Charge phone and power banks now.", "Avoid flooded roads and keep essentials dry."], hotlines };
    }
    return { weather, calamity };
  }

  function upsertMemoryInBrain(brain, op) {
    const nodes = brain.memory_core.nodes, edges = brain.memory_core.edges, now = new Date().toISOString();
    const key = String(op.key || uid("mem")).trim(), val = String(op.value || "").trim();
    if (!val) return null;
    const cat = ["identity", "preferences", "goals", "routines", "people", "rules"].includes(op.category) ? op.category : "preferences";
    const sub = String(op.subcategory || "general").trim(), details = String(op.details || val).trim();
    const triggers = Array.isArray(op.triggers) && op.triggers.length ? op.triggers.map(String).slice(0, 6) : [cat];
    let node = nodes.find((n) => n.key === key || (op.id && n.id === op.id));
    if (node) {
      node.value = val; node.details = details; node.category = cat; node.subcategory = sub;
      node.triggers = Array.from(new Set([...(node.triggers || []), ...triggers])).slice(0, 6);
      if (Array.isArray(op.media_urls)) node.media_urls = Array.from(new Set([...(node.media_urls || []), ...op.media_urls])).slice(0, 4);
      node.updated_at = now;
    } else {
      node = { id: uid("mem"), key, type: cat === "rules" ? "standing_rule" : "preference", category: cat, subcategory: sub, value: val, details, media_urls: Array.isArray(op.media_urls) ? op.media_urls : [], triggers, confidence: 0.9, created_at: now, updated_at: now };
      nodes.unshift(node);
    }
    const tSet = new Set(node.triggers.map((x) => x.toLowerCase()));
    for (const other of nodes) {
      if (other.id === node.id) continue;
      const overlap = (other.triggers || []).some((x) => tSet.has(String(x).toLowerCase()));
      if (!overlap && other.category !== node.category) continue;
      if (!edges.some((e) => (e.source_id === node.id && e.target_id === other.id) || (e.source_id === other.id && e.target_id === node.id))) {
        edges.push({ id: uid("edg"), source_id: node.id, target_id: other.id, relation: overlap ? "shared_context" : ("cluster_" + node.category) });
      }
    }
    return node;
  }

  function applySelfLearning(brain, sl) {
    if (!sl || typeof sl !== "object") return false;
    const sm = brain.self_model; let changed = false;
    if (typeof sl.lesson === "string" && sl.lesson.trim()) {
      const txt = sl.lesson.trim();
      if (!sm.lessons_learned.some((x) => (typeof x === "string" ? x : x.text) === txt)) {
        sm.lessons_learned.unshift({ text: txt, at: new Date().toISOString() });
        sm.lessons_learned = sm.lessons_learned.slice(0, 24);
        sm.total_learned_count = (sm.total_learned_count || 0) + 1; changed = true;
      }
    }
    if (typeof sl.focus_update === "string" && sl.focus_update.trim()) { sm.active_focus = Array.from(new Set([sl.focus_update.trim(), ...(sm.active_focus || [])])).slice(0, 6); changed = true; }
    if (typeof sl.style_note === "string" && sl.style_note.trim()) { sm.style_notes = sl.style_note.trim(); changed = true; }
    if (typeof sl.reflection === "string" && sl.reflection.trim()) { sm.last_reflection = sl.reflection.trim(); changed = true; }
    if (changed) sm.updated_at = new Date().toISOString();
    return changed;
  }

  function retrieveRelevantMemories(brain, query, limit) {
    const nodes = brain.memory_core.nodes || [], edges = brain.memory_core.edges || [], lim = limit || 6;
    if (nodes.length <= lim) return nodes;
    const selected = new Map();
    nodes.filter((n) => n.key === "user.preferred_name" || n.type === "standing_rule").slice(0, 3).forEach((n) => selected.set(n.id, n));
    const q = String(query || "").toLowerCase(), toks = q.split(/\W+/).filter((w) => w.length > 2);
    const ranked = nodes.map((n) => { let s = 0.1; const hay = `${n.key} ${n.category} ${n.value} ${n.details} ${(n.triggers || []).join(" ")}`.toLowerCase(); for (const tok of toks) { if (hay.includes(tok)) s += 1.5; } return { n, s }; }).sort((a, b) => b.s - a.s);
    const seeds = ranked.slice(0, 3); seeds.forEach((x) => selected.set(x.n.id, x.n));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const x of seeds) { for (const e of edges) { if (selected.size >= lim) break; const nb = e.source_id === x.n.id ? e.target_id : (e.target_id === x.n.id ? e.source_id : null); if (nb && byId.has(nb) && !selected.has(nb)) selected.set(nb, byId.get(nb)); } }
    return Array.from(selected.values()).slice(0, lim);
  }

  async function generateDynamicGreeting(brain) {
    const name = brain.profile.userName ? `, ${brain.profile.userName}` : "";
    const tc = getLocalTimeContext();
    const greetWord = tc.hour_24 < 12 ? "Good morning" : tc.hour_24 < 17 ? "Good afternoon" : "Good evening";
    const fallback = `${greetWord}${name}. How is your ${tc.time_of_day} going so far?`;
    if (!getAllKeys(brain, true).length || navigator.onLine === false) return fallback;
    const focus = (brain.self_model && brain.self_model.active_focus && brain.self_model.active_focus[0]) || "";
    const cacheKey = `${tc.time_of_day}|${tc.local_date}|${name}|${brain.memory_core.nodes.length}|${focus}`;
    if (greetingCache.key === cacheKey && Date.now() - greetingCache.at < 30 * 60 * 1000) return greetingCache.text;
    try {
      const prompt = `You are Cali, an alive, warm JARVIS-like personal companion. Local time: ${tc.local_time} (${tc.time_of_day}) on ${tc.local_date} (${tc.timezone}). Active focus: ${focus || "general"}. Write ONE natural conversational greeting (max 2 sentences, under 28 words) for ${brain.profile.userName || "the user"} matching ${tc.time_of_day}. Never recite weather or task counts. Plain text only.`;
      const out = await callGeminiWithFailover(brain, "", prompt, null, { preferWorker: true, plainText: true, maxTokens: 80 });
      const txt = String(out.data || "").trim();
      if (txt.length > 8) { greetingCache = { key: cacheKey, text: txt, at: Date.now() }; return txt; }
    } catch {}
    return fallback;
  }

  // ---------- TIER-0 ZERO-TOKEN FAST-PATH (QUICK WIN #4) ----------
  async function tryTier0FastPath(brain, userMessage) {
    const clean = String(userMessage || "").toLowerCase().trim().replace(/[.!?]+$/g, "");
    if (/^(check|what is my|show)\s+(phone\s+)?battery(\s+level)?$/i.test(clean)) {
      const tel = await getNativeTelemetry();
      const msg = tel.batteryPct !== null ? `Your battery is at ${tel.batteryPct}%${tel.isCharging ? " and charging" : ""}.` : "Battery telemetry is currently unavailable.";
      return { response: { status: "ok", message: msg, suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Instant sensor"], stagedCount: 0 };
    }
    if (/^(scan|check)\s+(my\s+)?(lan|local network|wifi devices)$/i.test(clean)) {
      const res = await getWifiAndLanInfo(true);
      const ssid = res.wifi && res.wifi.ssid ? res.wifi.ssid : "your Wi-Fi";
      const msg = `Connected to ${ssid}${res.wifi && res.wifi.ip ? ` (${res.wifi.ip})` : ""}. Discovered ${res.devices.length} device(s) on your LAN.`;
      return { response: { status: "ok", message: msg, suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["LAN scanned"], stagedCount: 0 };
    }
    if (/^(run|check|test)\s+(my\s+)?(internet\s+)?speed(\s*test)?$/i.test(clean)) {
      const st = await runSpeedTest(false);
      const msg = st.ok ? `4-stream download speed: ${st.download_mbps} Mbps • Ping: ${st.latency_ms} ms (${st.transferred_mb} MB tested).` : "Opened fast.com in your Android browser.";
      return { response: { status: "ok", message: msg, suggested_replies: [] }, model: "Tier-0 Native (0 tokens)", usedFailover: false, keySlot: "LOCAL", executed: ["Speedtest"], stagedCount: 0 };
    }
    return null;
  }

  // Static-first immutable system prompt prefix (unlocks Gemini 90% Implicit Context Caching)
  const STATIC_CHAT_SYSTEM_PROMPT = [
    "You are Cali — an alive, self-aware, continuously learning JARVIS-inspired personal companion running natively on Android.",
    "Return ONLY valid JSON: {\"status\":\"ok|needs_confirmation\",\"message\":\"...\",\"suggested_replies\":[],\"actions\":[{\"capability\":\"...\",\"params\":{}}],\"memory_ops\":[{\"op\":\"upsert\",\"key\":\"...\",\"value\":\"...\",\"details\":\"...\",\"category\":\"identity|preferences|goals|routines|people|rules\",\"subcategory\":\"...\",\"triggers\":[]}],\"self_learning\":{\"lesson\":\"\",\"focus_update\":\"\",\"style_note\":\"\",\"reflection\":\"\"}}.",
    "PERSONALITY: Speak naturally like a trusted companion who grows alongside the user. Always use local_clock from the user payload for time/date.",
    "CAPABILITIES: add_note({text}), add_reminder({text,due_at}), complete_item({text}), delete_item({text,reason}), clear_completed({reason}), log_journal_entry({title,raw_text,mood,advice_given}), search_web({query}), read_clipboard({}), open_url({url}), run_speedtest({open_fast}), get_current_location({}), get_network_and_lan({scan_devices}), wake_lan_device({mac}), list_artifacts({}), read_artifact({title}), create_artifact({title,format,content}), update_artifact({title,format,content}), start_deep_research({topic}).",
    "DEEP RESEARCH & THINKING: Whenever the user asks for deep research, a thorough analysis, multi-source comparison, or background investigation, emit start_deep_research({topic}) and let them know the multi-agent research is running in the background and you will notify them when the cited Markdown report is ready.",
    "LIVE WEB GROUNDING: When asked about current/latest news or real-time facts, call search_web first so your response and artifact reflect real current events.",
    "SELF-LEARNING LOOP: Whenever the user shares a preference, project, correction, person, or goal, record it in memory_ops[] AND populate self_learning.lesson.",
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
      { name: "start_deep_research", description: "Launch background multi-agent demolab Deep Research on a topic with automatic multi-key handoff and completion notification.", parameters: { type: "OBJECT", properties: { topic: { type: "STRING" } }, required: ["topic"] } },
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
    const brain = window.CaliVault.getBrain();
    if (!brain) return { result: { ok: false, error: "Vault locked" }, mutated: false };
    const tasks = brain.workspace.tasks;
    if (name === "add_note" && args.text) { tasks.unshift({ id: uid("tsk"), kind: "note", text: String(args.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, saved_note: args.text }, mutated: true, label: "Note saved" }; }
    if (name === "add_reminder" && args.text) { tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(args.text).trim(), due_at: args.due_at || null, done: false, created_at: new Date().toISOString() }); await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, saved_reminder: args.text }, mutated: true, label: "Reminder saved" }; }
    if (name === "complete_item" && args.text) { const hit = tasks.find((t) => !t.done && t.text.toLowerCase().includes(String(args.text).toLowerCase())); if (hit) { hit.done = true; await window.CaliVault.seal(); await syncHomeWidget(brain); return { result: { ok: true, completed: hit.text }, mutated: true, label: "Marked done" }; } return { result: { ok: false, error: "Item not found" }, mutated: false }; }
    if (name === "list_notes_and_reminders") return { result: { ok: true, notes: tasks.filter((t) => !t.done && t.kind === "note").map((t) => t.text), reminders: tasks.filter((t) => !t.done && t.kind !== "note").map((t) => ({ text: t.text, due_at: t.due_at })) }, mutated: false };
    if (name === "search_memories") return { result: { ok: true, memories: retrieveRelevantMemories(brain, args.query || "", 6).map((m) => ({ key: m.key, value: m.value, details: m.details })) }, mutated: false };
    if (name === "save_memory" && args.value) { const saved = upsertMemoryInBrain(brain, args); applySelfLearning(brain, { lesson: String(args.value) }); await window.CaliVault.seal(); return { result: { ok: true, saved_key: saved ? saved.key : null, backed_up: true }, mutated: true, label: "Learned & backed up" }; }
    if (name === "start_deep_research" && args.topic) { const job = await startDeepResearch(args.topic); return { result: { ok: true, job_id: job.id, message: "Deep research launched in the background. You will be notified when complete." }, mutated: true, label: "Deep Research started" }; }
    if (name === "list_artifacts") return { result: { ok: true, artifacts: (brain.workspace.artifacts || []).map((a) => ({ id: a.id, title: a.title, format: a.format, is_image: a.is_image, updated_at: a.updated_at })) }, mutated: false };
    if (name === "read_artifact") { const q = String(args.title || "").toLowerCase(); const hit = (brain.workspace.artifacts || []).find((a) => a.title.toLowerCase().includes(q) || (a.filename || "").toLowerCase().includes(q)); return hit ? { result: { ok: true, title: hit.title, format: hit.format, content: hit.is_image ? "[Image artifact]" : hit.content.slice(0, 6000) }, mutated: false } : { result: { ok: false, error: "Artifact not found" }, mutated: false }; }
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

  window.CaliBrain = {
    LIVE_VOICE_TOOLS,
    setResearchListener(fn) { researchListener = fn; },
    getLocalTimeContext,
    fetchAvailableModels,
    getVoiceCandidates,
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
      const o = opts || {};
      const brain = window.CaliVault.getBrain();
      if (!brain) throw new Error("Unlock your encrypted vault first.");

      // Tier-0 Zero-Token Fast-Path for instant hardware queries (when no photo attached)
      if (!o.imageDataUrl) {
        const fast = await tryTier0FastPath(brain, userMessage);
        if (fast) return fast;
      }

      const [telemetry, wxBundle] = await Promise.all([
        getNativeTelemetry(),
        fetchWeatherAndCalamity(brain.profile.location || {})
      ]);

      recentTurns.push({ role: "user", text: userMessage });
      if (recentTurns.length > 10) recentTurns.shift();

      // Static-first payload ordering (stable profile/memory first, volatile clock/message last for 90% caching)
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
        recent_turns: recentTurns.slice(-6),
        weather: wxBundle.weather,
        device_telemetry: telemetry,
        local_clock: getLocalTimeContext(),
        environment: o.environment || "private",
        user_message: userMessage,
        ...(extra || {})
      });

      let turnOut = await callGeminiWithFailover(brain, STATIC_CHAT_SYSTEM_PROMPT, buildPayload(), o.imageDataUrl, { maxTokens: 2048 });
      let res = turnOut.data || {};
      const executed = [];
      let stagedCount = 0;
      let learnedSomething = false;

      const applyOps = async (obj) => {
        const readToolResults = [];
        if (applySelfLearning(brain, obj.self_learning)) learnedSomething = true;
        const memOps = Array.isArray(obj.memory_ops) ? obj.memory_ops : [];
        for (const op of memOps) {
          if (!op || !op.key) continue;
          const existing = brain.memory_core.nodes.find((n) => n.key === op.key);
          if (op.op === "delete" && existing) {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_memory", params: { key: op.key }, title: `Forget memory: ${op.key}`, summary: "Remove this memory from Memory Core.", reason: "Proposed during chat.", before_value: String(existing.value), after_value: null });
            stagedCount++; continue;
          }
          if (existing && String(existing.value).trim() !== String(op.value || "").trim() && !op.key.startsWith("user.")) {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "update_memory", params: { key: op.key, after_value: op.value, details: op.details || op.value, category: op.category, subcategory: op.subcategory, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined }, title: `Update memory: ${op.key}`, summary: "Modify an existing memory node.", reason: "Updated info shared in chat.", before_value: String(existing.value), after_value: String(op.value) });
            stagedCount++; continue;
          }
          upsertMemoryInBrain(brain, { ...op, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined });
          learnedSomething = true;
        }

        const actions = Array.isArray(obj.actions) ? obj.actions : [];
        for (const act of actions) {
          if (!act || !act.capability) continue;
          const p = act.params || {};
          if (act.capability === "add_note" && p.text) { brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "note", text: String(p.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() }); executed.push("Note saved"); }
          else if (act.capability === "add_reminder" && p.text) { brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(p.text).trim(), due_at: p.due_at || null, done: false, created_at: new Date().toISOString() }); executed.push("Reminder saved"); }
          else if (act.capability === "complete_item" && p.text) { const hit = brain.workspace.tasks.find((t) => !t.done && t.text.toLowerCase().includes(String(p.text).toLowerCase())); if (hit) { hit.done = true; executed.push("Marked done"); } }
          else if (act.capability === "delete_item") { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_item", params: { text: p.text || "" }, title: `Delete "${p.text || "item"}"?`, summary: "Permanently remove this item.", reason: p.reason || "Requested in chat.", before_value: p.text || null, after_value: null }); stagedCount++; }
          else if (act.capability === "clear_completed") { brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "clear_completed", params: {}, title: "Clear completed items?", summary: "Remove all items marked as done.", reason: p.reason || "Requested in chat.", before_value: null, after_value: null }); stagedCount++; }
          else if (act.capability === "log_journal_entry" && (o.environment || "private") === "private") { brain.workspace.journal_entries.unshift({ id: uid("jrn"), timestamp: new Date().toISOString(), title: p.title || "Reflection", raw_text: p.raw_text || userMessage, mood: p.mood || "Reflective", advice_given: p.advice_given || "" }); executed.push("Journal logged"); }
          else if (act.capability === "start_deep_research" && p.topic) { await startDeepResearch(p.topic); executed.push("Background Research started"); }
          else if (act.capability === "create_artifact" || act.capability === "update_artifact") { if (p.title && p.content) { await createOrUpdateArtifact(brain, p); executed.push("Artifact saved"); } }
          else if (act.capability === "list_artifacts") { readToolResults.push({ capability: "list_artifacts", result: { artifacts: (brain.workspace.artifacts || []).map((a) => ({ title: a.title, format: a.format, updated_at: a.updated_at })) } }); }
          else if (act.capability === "read_artifact") { const q = String(p.title || "").toLowerCase(); const hit = (brain.workspace.artifacts || []).find((a) => a.title.toLowerCase().includes(q)); readToolResults.push({ capability: "read_artifact", result: hit ? { ok: true, title: hit.title, content: hit.is_image ? "[Image]" : hit.content.slice(0, 6000) } : { ok: false, error: "Not found" } }); }
          else if (act.capability === "search_web") { readToolResults.push({ capability: "search_web", result: await performWebSearch(p.query || userMessage) }); }
          else if (act.capability === "read_clipboard") { readToolResults.push({ capability: "read_clipboard", result: { text: await readClipboardNative() } }); }
          else if (act.capability === "get_current_location") { readToolResults.push({ capability: "get_current_location", result: await getNativeLocation(brain, true) }); }
          else if (act.capability === "get_network_and_lan") { readToolResults.push({ capability: "get_network_and_lan", result: await getWifiAndLanInfo(p.scan_devices !== false) }); }
          else if (act.capability === "wake_lan_device" && p.mac) { readToolResults.push({ capability: "wake_lan_device", result: await wakeLanDevice(p.mac, p.broadcast) }); }
          else if (act.capability === "open_url" && p.url) { await openUrlNative(p.url); executed.push("Opened browser"); }
          else if (act.capability === "run_speedtest") { readToolResults.push({ capability: "run_speedtest", result: await runSpeedTest(Boolean(p.open_fast)) }); }
        }
        return readToolResults;
      };

      const toolResults = await applyOps(res);
      if (toolResults.length > 0) {
        executed.push("Live sensor checked");
        turnOut = await callGeminiWithFailover(brain, STATIC_CHAT_SYSTEM_PROMPT, buildPayload({ tool_results: toolResults }), null, { maxTokens: 2048 });
        res = turnOut.data || {};
        await applyOps(res);
      }

      if (learnedSomething) executed.push("Learned & backed up");
      if (res.message) recentTurns.push({ role: "cali", text: res.message });
      await window.CaliVault.seal();
      await syncHomeWidget(brain);
      return { response: res, model: turnOut.model, usedFailover: turnOut.usedFailover, keySlot: turnOut.keySlot, executed: Array.from(new Set(executed)), stagedCount };
    }
  };
})();
