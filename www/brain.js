(function () {
  'use strict';

  const CLUSTERS = ["identity", "preferences", "goals", "routines", "people", "rules"];
  const recentTurns = [];
  let greetingCache = null;

  function uid(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 10);
  }

  function inferCluster(key, val, triggers) {
    const hay = `${key} ${val} ${(triggers || []).join(" ")}`.toLowerCase();
    if (/\b(rule|standing|never|always|bill|budget|device|phone)\b/.test(hay)) return { category: "rules", subcategory: "standing_rules" };
    if (/user\.|\b(name|call me|language|taglish|manila|quezon)\b/.test(hay)) return { category: "identity", subcategory: "basics" };
    if (/\b(mom|dad|family|friend|partner|boss|pet|birthday)\b/.test(hay)) return { category: "people", subcategory: "family" };
    if (/\b(goal|want|need|plan|build|project|buy|focus)\b/.test(hay)) return { category: "goals", subcategory: "active_projects" };
    if (/\b(morning|night|sleep|wake|routine|habit|workout|quiet)\b/.test(hay)) return { category: "routines", subcategory: "schedule_patterns" };
    return { category: "preferences", subcategory: "likes" };
  }

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function compressImageDataUrl(dataUrl, maxDim = 1080, quality = 0.8) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        try { resolve(c.toDataURL("image/jpeg", quality)); } catch { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  async function getNativeTelemetry() {
    const plugins = getPlugins();
    const out = { batteryPct: null, isCharging: false, networkConnected: navigator.onLine !== false, connectionType: "unknown", platform: "web" };
    try {
      if (plugins.Device) {
        const [bat, info] = await Promise.all([plugins.Device.getBatteryInfo(), plugins.Device.getInfo()]);
        if (typeof bat.batteryLevel === "number") out.batteryPct = Math.round(bat.batteryLevel * 100);
        out.isCharging = Boolean(bat.isCharging);
        out.platform = info.platform || "android";
      } else if (navigator.getBattery) {
        const b = await navigator.getBattery();
        out.batteryPct = Math.round(b.level * 100);
        out.isCharging = Boolean(b.charging);
      }
    } catch {}
    try {
      if (plugins.Network) {
        const st = await plugins.Network.getStatus();
        out.networkConnected = Boolean(st.connected);
        out.connectionType = st.connectionType || "unknown";
      }
    } catch {}
    return out;
  }

  async function notifyNative(title, body) {
    try {
      const { LocalNotifications } = getPlugins();
      if (!LocalNotifications) return;
      await LocalNotifications.requestPermissions();
      await LocalNotifications.schedule({
        notifications: [{ id: Math.floor(Math.random() * 90000) + 1000, title, body, schedule: { at: new Date(Date.now() + 250) } }]
      });
    } catch {}
  }

  async function hapticTap() {
    const brain = window.CaliVault.getBrain();
    if (brain && brain.profile && brain.profile.prefs && brain.profile.prefs.haptics === false) return;
    try {
      const { Haptics } = getPlugins();
      if (Haptics && Haptics.impact) await Haptics.impact({ style: "LIGHT" });
      else if (navigator.vibrate) navigator.vibrate(12);
    } catch {}
  }

  async function readClipboardNative() {
    try {
      const { Clipboard } = getPlugins();
      if (Clipboard && Clipboard.read) {
        const res = await Clipboard.read();
        return res && res.value ? String(res.value).slice(0, 1500) : null;
      }
      if (navigator.clipboard && navigator.clipboard.readText) {
        return (await navigator.clipboard.readText()).slice(0, 1500);
      }
    } catch {}
    return null;
  }

  async function fetchWeatherAndCalamity(loc) {
    const lat = (loc && loc.lat) || 14.676;
    const lon = (loc && loc.lon) || 121.0437;
    const labelLoc = (loc && loc.label) || "Quezon City";
    let weather = { status: "Partly Cloudy", temperature_c: 29, rain_prob_next_6h: 25, location: labelLoc, storm_risk: false };
    let calamity = { active: false, kind: "none", headline: "", guidelines: [], hotlines: ["National Emergency Hotline: 911", "NDRRMC Operations: (02) 8911-5061", "Philippine Red Cross: 143", "Quezon City Helpline: 122"] };
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&hourly=precipitation_probability&forecast_days=1&timezone=Asia%2FManila`;
      const res = await fetch(url);
      if (res.ok) {
        const d = await res.json();
        const code = Number(d?.current?.weather_code ?? 2);
        const wind = Math.round(Number(d?.current?.wind_speed_10m ?? 10));
        const probs = Array.isArray(d?.hourly?.precipitation_probability) ? d.hourly.precipitation_probability.slice(0, 6) : [];
        const rain6 = probs.length ? Math.max(...probs) : 20;
        const lbl = code >= 95 ? "Thunderstorm" : code >= 61 ? "Rainy" : code >= 51 ? "Drizzle" : code === 3 ? "Overcast" : code === 2 ? "Partly Cloudy" : "Clear";
        weather = { status: lbl, temperature_c: Math.round(Number(d?.current?.temperature_2m ?? 29)), rain_prob_next_6h: rain6, location: labelLoc, storm_risk: code >= 95 || wind >= 50 };
      }
    } catch {}
    try {
      const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
      const qUrl = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${encodeURIComponent(since)}&latitude=${lat}&longitude=${lon}&maxradiuskm=250&minmagnitude=4.2`;
      const qRes = await fetch(qUrl);
      if (qRes.ok) {
        const qd = await qRes.json();
        const feat = Array.isArray(qd?.features) && qd.features.length ? qd.features[0] : null;
        if (feat) {
          const mag = Number(feat.properties?.mag || 0).toFixed(1);
          const place = String(feat.properties?.place || "nearby Luzon");
          calamity = {
            ...calamity, active: true, kind: "earthquake",
            headline: `M${mag} Earthquake Detected near ${place}`,
            guidelines: ["Drop, Cover, and Hold On during aftershocks away from windows.", "Inspect gas, water, and breakers before turning appliances on.", "Keep flashlight, power bank, and essentials nearby."]
          };
        }
      }
    } catch {}
    if (!calamity.active && (weather.storm_risk || weather.rain_prob_next_6h >= 75)) {
      calamity = {
        ...calamity, active: true, kind: weather.storm_risk ? "storm" : "heavy_rain",
        headline: weather.storm_risk ? `Storm Advisory in ${labelLoc}` : `Heavy Rain Ahead (${weather.rain_prob_next_6h}%) in ${labelLoc}`,
        guidelines: ["Charge phone and power banks to 100%.", "Keep drinking water and essential meds accessible.", "Avoid flooded roads and keep devices dry."]
      };
    }
    return { weather, calamity };
  }

  async function performWebSearch(query) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return { ok: false, error: "Empty query" };
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
    try {
      const { CapacitorHttp } = getPlugins();
      let html = "";
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile)" } });
        html = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
      } else {
        const res = await fetch(url);
        html = await res.text();
      }
      const results = [];
      const rx = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = rx.exec(html)) && results.length < 5) {
        const title = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (title) results.push({ title, url: m[1] });
      }
      return { ok: true, query: cleanQ, results };
    } catch (err) {
      return { ok: false, query: cleanQ, error: err.message };
    }
  }

  function linkMemoryEdges(brain, node) {
    const edges = brain.memory_core.edges;
    const nodes = brain.memory_core.nodes;
    const trigs = new Set((node.triggers || []).map((t) => String(t).toLowerCase()));
    for (const other of nodes) {
      if (other.id === node.id) continue;
      const overlap = (other.triggers || []).filter((t) => trigs.has(String(t).toLowerCase())).length;
      if (overlap === 0 && other.category !== node.category) continue;
      const exists = edges.some((e) => (e.source_id === node.id && e.target_id === other.id) || (e.source_id === other.id && e.target_id === node.id));
      if (!exists) {
        edges.push({ id: uid("edg"), source_id: node.id, target_id: other.id, relation: overlap > 0 ? "shared_context" : `cluster_${node.category}` });
      }
    }
  }

  function upsertMemoryInBrain(brain, op) {
    const now = new Date().toISOString();
    const nodes = brain.memory_core.nodes;
    const existing = nodes.find((n) => n.key === op.key || (op.id && n.id === op.id));
    const inferred = inferCluster(op.key || "", op.value || "", op.triggers);
    const cat = CLUSTERS.includes(op.category) ? op.category : inferred.category;
    const sub = op.subcategory || inferred.subcategory;
    if (existing) {
      existing.value = String(op.value || existing.value);
      existing.details = String(op.details || existing.value);
      existing.category = cat;
      existing.subcategory = sub;
      existing.triggers = Array.from(new Set([...(existing.triggers || []), ...(op.triggers || [])])).slice(0, 6);
      if (Array.isArray(op.media_urls)) existing.media_urls = Array.from(new Set([...(existing.media_urls || []), ...op.media_urls])).slice(0, 4);
      existing.updated_at = now;
      linkMemoryEdges(brain, existing);
      return existing;
    }
    const created = {
      id: uid("mem"), key: op.key || uid("mem"), type: op.type || "preference",
      category: cat, subcategory: sub, value: String(op.value || ""), details: String(op.details || op.value || ""),
      media_urls: Array.isArray(op.media_urls) ? op.media_urls.slice(0, 4) : [],
      triggers: Array.isArray(op.triggers) && op.triggers.length ? op.triggers.slice(0, 6) : [cat],
      confidence: 0.92, created_at: now, updated_at: now
    };
    nodes.unshift(created);
    linkMemoryEdges(brain, created);
    return created;
  }

  function retrieveGraphContext(brain, query, limit = 6) {
    const nodes = brain.memory_core.nodes || [];
    if (nodes.length <= limit) return nodes;
    const lower = String(query || "").toLowerCase();
    const toks = lower.split(/\W+/).filter((w) => w.length > 2);
    const ranked = nodes.map((m) => {
      let score = m.category === "identity" ? 1.5 : 0.2;
      const hay = `${m.key} ${m.value} ${m.details} ${(m.triggers || []).join(" ")}`.toLowerCase();
      for (const tok of toks) { if (hay.includes(tok)) score += 1.8; }
      return { m, score };
    }).sort((a, b) => b.score - a.score);
    return ranked.slice(0, limit).map((x) => x.m);
  }

  function extractJson(raw) {
    const cleaned = String(raw || "").replace(/```json\s*/gi, "").replace(/```/g, "").trim();
    try { return JSON.parse(cleaned); } catch {
      const s = cleaned.indexOf("{"), e = cleaned.lastIndexOf("}");
      if (s !== -1 && e > s) return JSON.parse(cleaned.slice(s, e + 1));
      return { status: "ok", message: cleaned || "Done.", actions: [], memory_ops: [], suggested_replies: [] };
    }
  }

  function getActiveKey(brain, preferWorker) {
    if (preferWorker && Array.isArray(brain.keys.pool) && brain.keys.pool.length > 0) {
      return brain.keys.pool[Math.floor(Math.random() * brain.keys.pool.length)] || brain.keys.K0;
    }
    return brain.keys.K0;
  }

  async function callGeminiJson(apiKey, model, systemPrompt, userPayload, imageDataUrl) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const parts = [{ text: userPayload }];
    if (imageDataUrl && imageDataUrl.startsWith("data:image/")) {
      const m = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.45, maxOutputTokens: 820, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
    }
    const data = await res.json();
    return extractJson(data?.candidates?.[0]?.content?.parts?.[0]?.text || "");
  }

  async function generateDynamicGreeting(brain) {
    const hr = new Date().getHours();
    const period = hr < 12 ? "morning" : hr < 18 ? "afternoon" : "evening";
    const who = brain.profile.userName ? `, ${brain.profile.userName}` : "";
    const fallback = `Good ${period}${who}. How is your ${period} going so far?`;
    const cacheKey = `${brain.profile.userName}|${period}|${brain.memory_core.nodes.length}`;
    if (greetingCache && greetingCache.key === cacheKey && Date.now() - greetingCache.at < 45 * 60 * 1000) return greetingCache.text;
    const apiKey = getActiveKey(brain, true);
    if (!apiKey) return fallback;
    try {
      const model = (brain.profile.models && brain.profile.models.chat) || "gemini-3.1-flash";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const recent = brain.memory_core.nodes.slice(0, 3).map((m) => m.value);
      const openCount = brain.workspace.tasks.filter((t) => !t.done && t.kind !== "note").length;
      const prompt = `You are Cali, a warm JARVIS-style personal companion. Write ONE conversational 1-2 sentence greeting (under 28 words) for ${brain.profile.userName || "the user"} in the ${period}. Do not recite raw weather or task counts. Context: ${JSON.stringify({ recent, openCount })}`;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.75, maxOutputTokens: 80 } }) });
      if (!res.ok) return fallback;
      const data = await res.json();
      const txt = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "").replace(/^["']|["']$/g, "").trim();
      if (txt.length > 8) { greetingCache = { key: cacheKey, text: txt, at: Date.now() }; return txt; }
    } catch {}
    return fallback;
  }

  const LIVE_VOICE_TOOLS = [{
    functionDeclarations: [
      { name: "add_note", description: "Save a new note to the encrypted vault.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "add_reminder", description: "Save a new reminder or task.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" }, due_at: { type: "STRING" } }, required: ["text"] } },
      { name: "complete_item", description: "Mark an existing reminder or note as done.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "list_notes_and_reminders", description: "Read active notes and open reminders.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_memories", description: "Search the Memory Core graph.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "save_memory", description: "Save a new fact, preference, goal, person, or routine into Memory Core.", parameters: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" }, details: { type: "STRING" }, category: { type: "STRING" } }, required: ["key", "value"] } },
      { name: "get_device_telemetry", description: "Check phone battery percentage, charging state, and network.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_web", description: "Search the live internet for current info.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } }
    ]
  }];

  async function executeVoiceTool(name, args) {
    const brain = window.CaliVault.getBrain();
    if (!brain) return { result: { ok: false, error: "Vault locked" }, mutated: false };
    if (name === "add_note" && args.text) {
      brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "note", text: String(args.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() });
      await window.CaliVault.seal(); return { result: { ok: true, saved: args.text }, mutated: true, label: "Note saved" };
    }
    if (name === "add_reminder" && args.text) {
      brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(args.text).trim(), due_at: args.due_at || null, done: false, created_at: new Date().toISOString() });
      await window.CaliVault.seal(); notifyNative("Cali Reminder", String(args.text).trim());
      return { result: { ok: true, saved: args.text }, mutated: true, label: "Reminder saved" };
    }
    if (name === "complete_item" && args.text) {
      const q = String(args.text).toLowerCase();
      const m = brain.workspace.tasks.find((t) => !t.done && t.text.toLowerCase().includes(q));
      if (m) { m.done = true; await window.CaliVault.seal(); return { result: { ok: true, completed: m.text }, mutated: true, label: "Marked done" }; }
      return { result: { ok: false, error: "Not found" }, mutated: false };
    }
    if (name === "list_notes_and_reminders") {
      return { result: { ok: true, notes: brain.workspace.tasks.filter((t) => !t.done && t.kind === "note").map((t) => t.text), reminders: brain.workspace.tasks.filter((t) => !t.done && t.kind !== "note").map((t) => t.text) }, mutated: false };
    }
    if (name === "search_memories") {
      const mems = retrieveGraphContext(brain, args.query || "", 6);
      return { result: { ok: true, memories: mems.map((m) => ({ key: m.key, category: m.category, value: m.value, details: m.details })) }, mutated: false };
    }
    if (name === "save_memory" && args.key && args.value) {
      upsertMemoryInBrain(brain, { key: args.key, value: args.value, details: args.details || args.value, category: args.category });
      await window.CaliVault.seal(); return { result: { ok: true, saved: args.key }, mutated: true, label: "Memory saved" };
    }
    if (name === "get_device_telemetry") {
      return { result: { ok: true, telemetry: await getNativeTelemetry() }, mutated: false };
    }
    if (name === "search_web") {
      return { result: await performWebSearch(args.query || ""), mutated: false };
    }
    return { result: { ok: false, error: "Unknown tool" }, mutated: false };
  }

  window.CaliBrain = {
    LIVE_VOICE_TOOLS,
    compressImageDataUrl,
    getNativeTelemetry,
    notifyNative,
    hapticTap,
    readClipboardNative,
    fetchWeatherAndCalamity,
    performWebSearch,
    upsertMemoryInBrain,
    generateDynamicGreeting,
    executeVoiceTool,

    async runChatTurn(userMessage, opts = {}) {
      const brain = window.CaliVault.getBrain();
      if (!brain) throw new Error("Unlock your encrypted vault first.");
      const apiKey = getActiveKey(brain, false);
      if (!apiKey) throw new Error("Add your Google AI Studio key (K0) in Control Center first.");

      const model = (brain.profile.models && brain.profile.models.chat) || "gemini-3.1-flash";
      const [telemetry, wxBundle] = await Promise.all([
        getNativeTelemetry(),
        fetchWeatherAndCalamity(brain.profile.location || {})
      ]);

      recentTurns.push({ role: "user", text: userMessage });
      if (recentTurns.length > 10) recentTurns.shift();

      const sysPrompt = [
        "You are Cali, a warm, composed, JARVIS-inspired personal Android companion.",
        "Return ONLY valid JSON: {\"status\":\"ok|needs_confirmation\",\"message\":\"...\",\"suggested_replies\":[],\"actions\":[{\"capability\":\"...\",\"params\":{}}],\"memory_ops\":[{\"op\":\"upsert\",\"key\":\"...\",\"value\":\"...\",\"details\":\"...\",\"category\":\"identity|preferences|goals|routines|people|rules\",\"subcategory\":\"...\",\"triggers\":[]}]}.",
        "GROUNDING: Only claim notes, reminders, or memories present in grounded_state or memory_context. Never narrate raw battery/network stats unless asked or urgent.",
        "CAPABILITIES: add_note({text}), add_reminder({text,due_at}), complete_item({text}), delete_item({text,reason}), clear_completed({reason}), log_journal_entry({title,raw_text,mood,advice_given}), search_web({query}), read_clipboard({}).",
        "AUTO-CAPTURE: Whenever the user shares personal info, preferences, goals, people, or routines, emit memory_ops[] with op:\"upsert\".",
        "REPLY CHIPS: Only populate suggested_replies (2-3 short direct answers) when your message asks a direct question; otherwise return []." 
      ].join(" ");

      const buildPayload = (extra) => JSON.stringify({
        user_name: brain.profile.userName || null,
        environment: opts.environment || "private",
        user_message: userMessage,
        recent_turns: recentTurns.slice(-6),
        grounded_state: {
          weather: wxBundle.weather,
          device_telemetry: telemetry,
          open_reminders: brain.workspace.tasks.filter((t) => !t.done && t.kind !== "note"),
          active_notes: brain.workspace.tasks.filter((t) => !t.done && t.kind === "note")
        },
        memory_context: retrieveGraphContext(brain, userMessage, 6).map((m) => ({ key: m.key, category: m.category, value: m.value, details: m.details })),
        ...(extra || {})
      });

      let res = await callGeminiJson(apiKey, model, sysPrompt, buildPayload(), opts.imageDataUrl);
      const executed = [];
      let stagedCount = 0;

      const applyOps = async (r) => {
        const memOps = Array.isArray(r.memory_ops) ? r.memory_ops : [];
        for (const op of memOps) {
          if (!op || !op.key) continue;
          upsertMemoryInBrain(brain, { ...op, media_urls: opts.imageDataUrl ? [opts.imageDataUrl] : undefined });
          executed.push("Memory Core updated");
        }
        const acts = Array.isArray(r.actions) ? r.actions : [];
        const readToolResults = [];
        for (const act of acts) {
          if (!act || !act.capability) continue;
          const p = act.params || {};
          if (act.capability === "add_note" && p.text) {
            brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "note", text: String(p.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() });
            executed.push("Note saved");
          } else if (act.capability === "add_reminder" && p.text) {
            brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(p.text).trim(), due_at: p.due_at || null, done: false, created_at: new Date().toISOString() });
            executed.push("Reminder saved");
            notifyNative("Cali Reminder Added", String(p.text).trim());
          } else if (act.capability === "complete_item" && p.text) {
            const q = String(p.text).toLowerCase();
            const match = brain.workspace.tasks.find((t) => !t.done && t.text.toLowerCase().includes(q));
            if (match) { match.done = true; executed.push("Marked done"); }
          } else if (act.capability === "delete_item" || act.capability === "clear_completed") {
            brain.workspace.pending_decisions.unshift({
              id: uid("dec"), capability: act.capability, params: p,
              title: act.capability === "clear_completed" ? "Clear completed items?" : `Delete "${p.text || "item"}"?`,
              summary: p.reason || "Requested during conversation.",
              before_value: p.text || null, after_value: null, created_at: new Date().toISOString()
            });
            stagedCount++;
          } else if (act.capability === "log_journal_entry" && opts.environment !== "shared") {
            brain.workspace.journal_entries.unshift({
              id: uid("jrn"), timestamp: new Date().toISOString(),
              title: String(p.title || "Reflection"), raw_text: String(p.raw_text || userMessage),
              mood: String(p.mood || "Reflective"), advice_given: String(p.advice_given || "")
            });
            executed.push("Journal logged");
          } else if (act.capability === "search_web") {
            readToolResults.push({ capability: "search_web", result: await performWebSearch(p.query || userMessage) });
          } else if (act.capability === "read_clipboard") {
            readToolResults.push({ capability: "read_clipboard", result: { text: await readClipboardNative() } });
          }
        }
        return readToolResults;
      };

      const toolResults = await applyOps(res);
      if (toolResults.length > 0) {
        executed.push("Web/Sense checked");
        res = await callGeminiJson(apiKey, model, sysPrompt, buildPayload({ tool_results: toolResults }));
        await applyOps(res);
      }

      if (res.message) recentTurns.push({ role: "cali", text: res.message });
      await window.CaliVault.seal();
      return { response: res, model, executed: Array.from(new Set(executed)), stagedCount };
    }
  };
})();
