(function () {
  "use strict";
  let poolIdx = 0;
  let greetingCache = { key: "", text: "", at: 0 };
  const recentTurns = [];

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function uid(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 10);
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
    return {
      local_date: localDate,
      local_time: localTime,
      hour_24: hr,
      time_of_day: timeOfDay,
      timezone: tz,
      utc_offset: `${sign}${offH}:${offM}`
    };
  }

  function getActiveKey(brain, preferWorker) {
    const pool = (brain.keys && Array.isArray(brain.keys.pool)) ? brain.keys.pool.filter(Boolean) : [];
    if (preferWorker && pool.length > 0) {
      const k = pool[poolIdx % pool.length];
      poolIdx++;
      return k;
    }
    return (brain.keys && brain.keys.K0 ? brain.keys.K0 : "").trim();
  }

  async function reverseGeocodeCoords(lat, lon) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=16&addressdetails=1`;
      const { CapacitorHttp } = getPlugins();
      let data = null;
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "CaliCompanion/0.9.3 (Android)", "Accept-Language": "en" } });
        data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      } else {
        const res = await fetch(url, { headers: { "Accept-Language": "en" } });
        if (res.ok) data = await res.json();
      }
      if (!data) return null;
      const a = data.address || {};
      const area = a.neighbourhood || a.suburb || a.quarter || a.village || a.road || "";
      const city = a.city || a.town || a.municipality || a.county || a.state || "";
      const shortLabel = [area, city].filter(Boolean).join(", ") || String(data.display_name || "").split(",").slice(0, 2).join(",").trim();
      return {
        label: shortLabel || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        exact_address: String(data.display_name || shortLabel || "").trim()
      };
    } catch {
      return null;
    }
  }

  async function getNativeLocation(brain, requestPerm) {
    const { Geolocation } = getPlugins();
    let lat = null, lon = null, accuracy = null;
    try {
      if (Geolocation && Geolocation.getCurrentPosition) {
        if (requestPerm !== false && Geolocation.requestPermissions) {
          await Geolocation.requestPermissions().catch(() => {});
        }
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
        if (pos && pos.coords) {
          lat = Number(pos.coords.latitude);
          lon = Number(pos.coords.longitude);
          accuracy = Number.isFinite(Number(pos.coords.accuracy)) ? Math.round(Number(pos.coords.accuracy)) : null;
        }
      } else if (navigator.geolocation) {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
        });
        lat = Number(pos.coords.latitude);
        lon = Number(pos.coords.longitude);
        accuracy = Number.isFinite(Number(pos.coords.accuracy)) ? Math.round(Number(pos.coords.accuracy)) : null;
      }
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : "Location permission denied or GPS disabled", location: brain && brain.profile ? brain.profile.location : null };
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { ok: false, error: "Could not lock GPS coordinates", location: brain && brain.profile ? brain.profile.location : null };
    }

    const geo = await reverseGeocodeCoords(lat, lon);
    const locObj = {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      accuracy_m: accuracy,
      label: (geo && geo.label) || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      exact_address: (geo && geo.exact_address) || "",
      source: "gps",
      updated_at: new Date().toISOString()
    };
    if (brain && brain.profile) {
      brain.profile.location = locObj;
      await window.CaliVault.seal();
    }
    return { ok: true, location: locObj };
  }

  async function getNativeTelemetry() {
    const out = { batteryPct: null, isCharging: false, networkConnected: navigator.onLine !== false, connectionType: "unknown", updatedAt: new Date().toISOString() };
    const { Device, Network } = getPlugins();
    try {
      if (Device && Device.getBatteryInfo) {
        const b = await Device.getBatteryInfo();
        if (typeof b.batteryLevel === "number") out.batteryPct = Math.round(b.batteryLevel * 100);
        out.isCharging = Boolean(b.isCharging);
      } else if (navigator.getBattery) {
        const b = await navigator.getBattery();
        out.batteryPct = Math.round(b.level * 100);
        out.isCharging = Boolean(b.charging);
      }
    } catch {}
    try {
      if (Network && Network.getStatus) {
        const n = await Network.getStatus();
        out.networkConnected = Boolean(n.connected);
        out.connectionType = n.connectionType || "unknown";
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
        notifications: [{ id: Math.floor(Date.now() % 100000), title, body, schedule: { at: new Date(Date.now() + 250) } }]
      });
    } catch {}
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

  async function openUrlNative(rawUrl) {
    let url = String(rawUrl || "").trim();
    if (!url) return { ok: false, error: "Missing URL" };
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try {
      const { Browser } = getPlugins();
      if (Browser && Browser.open) {
        await Browser.open({ url });
        return { ok: true, opened: url, via: "native_browser" };
      }
      window.open(url, "_blank", "noopener,noreferrer");
      return { ok: true, opened: url, via: "window_open" };
    } catch (err) {
      try { window.open(url, "_blank"); } catch {}
      return { ok: false, opened: url, error: err.message };
    }
  }

  async function runSpeedTest(openFastCom) {
    if (openFastCom) await openUrlNative("https://fast.com");
    try {
      const pingStart = performance.now();
      await fetch("https://speed.cloudflare.com/__down?bytes=1", { cache: "no-store" });
      const latencyMs = Math.round(performance.now() - pingStart);
      const dlStart = performance.now();
      const res = await fetch("https://speed.cloudflare.com/__down?bytes=2500000", { cache: "no-store" });
      const buf = await res.arrayBuffer();
      const sec = Math.max(0.05, (performance.now() - dlStart) / 1000);
      const mbps = Number(((buf.byteLength * 8) / sec / 1000000).toFixed(1));
      return { ok: true, download_mbps: mbps, latency_ms: latencyMs, opened_fast_com: Boolean(openFastCom) };
    } catch (err) {
      if (!openFastCom) await openUrlNative("https://fast.com");
      return { ok: false, opened_fast_com: true, error: err.message };
    }
  }

  async function compressImageDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1080;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            const r = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * r); h = Math.round(h * r);
          }
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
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
    const lat = loc && loc.lat ? loc.lat : 14.6760;
    const lon = loc && loc.lon ? loc.lon : 121.0437;
    const label = loc && loc.label ? loc.label : "Quezon City";
    const hotlines = ["Emergency: 911", "NDRRMC: (02) 8911-5061", "Red Cross: 143", "QC Helpline: 122"];
    let weather = { status: "Partly Cloudy", temp: 29, rainProb: 20, location: label, storm: false };
    let calamity = { active: false, headline: "", guidelines: [], hotlines };
    try {
      const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&hourly=precipitation_probability&forecast_days=1&timezone=auto`;
      const r = await fetch(wxUrl);
      if (r.ok) {
        const d = await r.json();
        const wind = Math.round(Number(d.current?.wind_speed_10m ?? 10));
        const dec = decodeWmo(Number(d.current?.weather_code ?? 2), wind);
        const probs = Array.isArray(d.hourly?.precipitation_probability) ? d.hourly.precipitation_probability.slice(0, 6) : [20];
        const rainProb = Math.max(...probs);
        weather = { status: dec.label, temp: Math.round(Number(d.current?.temperature_2m ?? 29)), rainProb, location: label, storm: dec.storm || wind >= 50 };
      }
    } catch {}
    try {
      const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
      const qUrl = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${encodeURIComponent(since)}&latitude=${lat}&longitude=${lon}&maxradiuskm=250&minmagnitude=4.2`;
      const qr = await fetch(qUrl);
      if (qr.ok) {
        const qd = await qr.json();
        const feat = Array.isArray(qd.features) && qd.features[0];
        if (feat && Number(feat.properties?.mag) >= 4.2) {
          calamity = {
            active: true,
            headline: `M${Number(feat.properties.mag).toFixed(1)} Earthquake • ${feat.properties.place || "Nearby"}`,
            guidelines: ["Drop, Cover, and Hold On during aftershocks.", "Check utilities and keep power banks charged.", "Keep essentials and flashlight reachable."],
            hotlines
          };
        }
      }
    } catch {}
    if (!calamity.active && (weather.storm || weather.rainProb >= 80)) {
      calamity = {
        active: true,
        headline: weather.storm ? `Storm Advisory • ${label}` : `Heavy Rain (${weather.rainProb}%) • ${label}`,
        guidelines: ["Charge phone and power banks now.", "Avoid flooded roads and keep essentials dry."],
        hotlines
      };
    }
    return { weather, calamity };
  }

  async function performWebSearch(query) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return { ok: false, error: "Empty query" };
    try {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
      const { CapacitorHttp } = getPlugins();
      let html = "";
      if (CapacitorHttp && CapacitorHttp.get) {
        const res = await CapacitorHttp.get({ url, headers: { "User-Agent": "Mozilla/5.0 (Android 16; Mobile) Firefox/128.0" } });
        html = String(res.data || "");
      } else {
        const res = await fetch(url);
        html = await res.text();
      }
      const results = [];
      const rx = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
      const srx = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\//gi;
      const titles = [], snips = [];
      let m;
      while ((m = rx.exec(html)) && titles.length < 4) titles.push(m[1].replace(/<[^>]+>/g, "").trim());
      while ((m = srx.exec(html)) && snips.length < 4) snips.push(m[1].replace(/<[^>]+>/g, "").trim());
      for (let i = 0; i < titles.length; i++) results.push({ title: titles[i], snippet: snips[i] || "" });
      return { ok: true, query: cleanQ, results };
    } catch (err) {
      return { ok: false, query: cleanQ, error: err.message };
    }
  }

  function upsertMemoryInBrain(brain, op) {
    const nodes = brain.memory_core.nodes;
    const edges = brain.memory_core.edges;
    const now = new Date().toISOString();
    const key = String(op.key || uid("mem")).trim();
    const val = String(op.value || "").trim();
    if (!val) return null;
    const cat = ["identity", "preferences", "goals", "routines", "people", "rules"].includes(op.category) ? op.category : "preferences";
    const sub = String(op.subcategory || "general").trim();
    const details = String(op.details || val).trim();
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
      const exists = edges.some((e) => (e.source_id === node.id && e.target_id === other.id) || (e.source_id === other.id && e.target_id === node.id));
      if (!exists) edges.push({ id: uid("edg"), source_id: node.id, target_id: other.id, relation: overlap ? "shared_context" : ("cluster_" + node.category) });
    }
    return node;
  }

  function retrieveRelevantMemories(brain, query, limit) {
    const nodes = brain.memory_core.nodes || [];
    const edges = brain.memory_core.edges || [];
    const lim = limit || 6;
    if (nodes.length <= lim) return nodes;
    const selected = new Map();
    nodes.filter((n) => n.key === "user.preferred_name" || n.type === "standing_rule").slice(0, 3).forEach((n) => selected.set(n.id, n));
    const q = String(query || "").toLowerCase();
    const toks = q.split(/\W+/).filter((w) => w.length > 2);
    const ranked = nodes.map((n) => {
      let s = 0.1;
      const hay = `${n.key} ${n.category} ${n.value} ${n.details} ${(n.triggers || []).join(" ")}`.toLowerCase();
      for (const tok of toks) { if (hay.includes(tok)) s += 1.5; }
      return { n, s };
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
  }

  async function callGeminiJson(apiKey, model, sysPrompt, payloadObj, imgDataUrl) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const parts = [{ text: JSON.stringify(payloadObj) }];
    if (imgDataUrl) {
      const m = String(imgDataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sysPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.45, maxOutputTokens: 760, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}${errTxt ? ": " + errTxt.slice(0, 140) : ""}`);
    }
    const data = await res.json();
    const raw = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "").replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    return JSON.parse(raw);
  }

  async function generateDynamicGreeting(brain) {
    const name = brain.profile.userName ? `, ${brain.profile.userName}` : "";
    const tc = getLocalTimeContext();
    const greetWord = tc.hour_24 < 12 ? "Good morning" : tc.hour_24 < 17 ? "Good afternoon" : "Good evening";
    const fallback = `${greetWord}${name}. How is your ${tc.time_of_day} going so far?`;
    const apiKey = getActiveKey(brain, true);
    if (!apiKey || navigator.onLine === false) return fallback;
    const cacheKey = `${tc.time_of_day}|${tc.local_date}|${name}|${brain.memory_core.nodes.length}`;
    if (greetingCache.key === cacheKey && Date.now() - greetingCache.at < 30 * 60 * 1000) return greetingCache.text;
    try {
      const model = (brain.profile.models && brain.profile.models.chat) || "gemini-3.1-flash";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const prompt = `You are Cali, a warm JARVIS-style companion. Current local time is ${tc.local_time} (${tc.time_of_day}) on ${tc.local_date} (${tc.timezone}). Write ONE short conversational greeting (max 2 sentences, under 28 words) for ${brain.profile.userName || "the user"} strictly matching ${tc.time_of_day}. Do NOT say evening in the morning. Do NOT recite weather stats or task counts. Plain text only.`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.75, maxOutputTokens: 70 } })
      });
      if (!res.ok) return fallback;
      const d = await res.json();
      const txt = String(d?.candidates?.[0]?.content?.parts?.[0]?.text || "").replace(/^["']|["']$/g, "").trim();
      if (txt.length > 8) {
        greetingCache = { key: cacheKey, text: txt, at: Date.now() };
        return txt;
      }
    } catch {}
    return fallback;
  }

  const LIVE_VOICE_TOOLS = [{
    functionDeclarations: [
      { name: "add_note", description: "Save a new note to the encrypted vault.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "add_reminder", description: "Save a reminder to Today Flow.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" }, due_at: { type: "STRING" } }, required: ["text"] } },
      { name: "complete_item", description: "Mark an existing reminder or note as done.", parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
      { name: "list_notes_and_reminders", description: "Read active notes and open reminders.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_memories", description: "Search the user Memory Core.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "save_memory", description: "Save a new memory node into Memory Core.", parameters: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" }, details: { type: "STRING" }, category: { type: "STRING" }, subcategory: { type: "STRING" } }, required: ["key", "value"] } },
      { name: "get_device_telemetry", description: "Check phone battery percentage, charging state, network, and exact local time.", parameters: { type: "OBJECT", properties: {} } },
      { name: "get_current_location", description: "Fetch exact live Android GPS coordinates and street/city address.", parameters: { type: "OBJECT", properties: {} } },
      { name: "search_web", description: "Search the live internet for current info.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },
      { name: "open_url", description: "Open a website URL natively in Android browser (e.g. https://fast.com).", parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
      { name: "run_speedtest", description: "Run an internet download speed and latency test and optionally open fast.com.", parameters: { type: "OBJECT", properties: { open_fast: { type: "BOOLEAN" } } } }
    ]
  }];

  async function executeVoiceTool(name, args) {
    const brain = window.CaliVault.getBrain();
    if (!brain) return { result: { ok: false, error: "Vault locked" }, mutated: false };
    const tasks = brain.workspace.tasks;
    if (name === "add_note" && args.text) {
      tasks.unshift({ id: uid("tsk"), kind: "note", text: String(args.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() });
      await window.CaliVault.seal();
      return { result: { ok: true, saved_note: args.text }, mutated: true, label: "Note saved" };
    }
    if (name === "add_reminder" && args.text) {
      tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(args.text).trim(), due_at: args.due_at || null, done: false, created_at: new Date().toISOString() });
      await window.CaliVault.seal();
      return { result: { ok: true, saved_reminder: args.text }, mutated: true, label: "Reminder saved" };
    }
    if (name === "complete_item" && args.text) {
      const q = String(args.text).toLowerCase();
      const hit = tasks.find((t) => !t.done && t.text.toLowerCase().includes(q));
      if (hit) { hit.done = true; await window.CaliVault.seal(); return { result: { ok: true, completed: hit.text }, mutated: true, label: "Marked done" }; }
      return { result: { ok: false, error: "Item not found" }, mutated: false };
    }
    if (name === "list_notes_and_reminders") {
      return { result: { ok: true, notes: tasks.filter((t) => !t.done && t.kind === "note").map((t) => t.text), reminders: tasks.filter((t) => !t.done && t.kind !== "note").map((t) => ({ text: t.text, due_at: t.due_at })) }, mutated: false };
    }
    if (name === "search_memories") {
      const mems = retrieveRelevantMemories(brain, args.query || "", 6);
      return { result: { ok: true, memories: mems.map((m) => ({ key: m.key, value: m.value, details: m.details })) }, mutated: false };
    }
    if (name === "save_memory" && args.value) {
      const saved = upsertMemoryInBrain(brain, args);
      await window.CaliVault.seal();
      return { result: { ok: true, saved_key: saved ? saved.key : null }, mutated: true, label: "Memory updated" };
    }
    if (name === "get_device_telemetry") {
      return { result: { ok: true, telemetry: await getNativeTelemetry(), local_clock: getLocalTimeContext() }, mutated: false };
    }
    if (name === "get_current_location") {
      const locRes = await getNativeLocation(brain, true);
      return { result: locRes, mutated: locRes.ok, label: locRes.ok ? "GPS updated" : "" };
    }
    if (name === "search_web") {
      return { result: await performWebSearch(args.query || ""), mutated: false };
    }
    if (name === "open_url") {
      return { result: await openUrlNative(args.url || ""), mutated: false, label: "Opened browser" };
    }
    if (name === "run_speedtest") {
      return { result: await runSpeedTest(Boolean(args.open_fast)), mutated: false, label: "Speedtest complete" };
    }
    return { result: { ok: false, error: "Unknown tool" }, mutated: false };
  }

  window.CaliBrain = {
    LIVE_VOICE_TOOLS,
    getLocalTimeContext,
    getNativeLocation,
    compressImageDataUrl,
    getNativeTelemetry,
    notifyNative,
    hapticTap,
    readClipboardNative,
    openUrlNative,
    runSpeedTest,
    fetchWeatherAndCalamity,
    performWebSearch,
    upsertMemoryInBrain,
    generateDynamicGreeting,
    executeVoiceTool,

    async runChatTurn(userMessage, opts) {
      const o = opts || {};
      const brain = window.CaliVault.getBrain();
      if (!brain) throw new Error("Unlock your encrypted vault first.");
      const apiKey = getActiveKey(brain, false);
      if (!apiKey) throw new Error("Add your Google AI Studio key (K0) in Control Center first.");

      const model = (brain.profile.models && brain.profile.models.chat) || "gemini-3.1-flash";
      const localClock = getLocalTimeContext();
      const [telemetry, wxBundle] = await Promise.all([
        getNativeTelemetry(),
        fetchWeatherAndCalamity(brain.profile.location || {})
      ]);

      recentTurns.push({ role: "user", text: userMessage });
      if (recentTurns.length > 10) recentTurns.shift();

      const sysPrompt = [
        "You are Cali, a warm, composed, JARVIS-inspired personal Android companion.",
        "Return ONLY valid JSON: {\"status\":\"ok|needs_confirmation\",\"message\":\"...\",\"suggested_replies\":[],\"actions\":[{\"capability\":\"...\",\"params\":{}}],\"memory_ops\":[{\"op\":\"upsert\",\"key\":\"...\",\"value\":\"...\",\"details\":\"...\",\"category\":\"identity|preferences|goals|routines|people|rules\",\"subcategory\":\"...\",\"triggers\":[]}]}.",
        `TIME AWARENESS: The user's exact local time is ${localClock.local_time} (${localClock.time_of_day}) on ${localClock.local_date} (${localClock.timezone}, UTC${localClock.utc_offset}). ALWAYS use local_clock for greetings and time references — NEVER use UTC.`,
        "GROUNDING: Only claim notes, reminders, or memories present in grounded_state or memory_context. Never narrate raw battery/network stats unless asked or urgent.",
        "CAPABILITIES: add_note({text}), add_reminder({text,due_at}), complete_item({text}), delete_item({text,reason}), clear_completed({reason}), log_journal_entry({title,raw_text,mood,advice_given}), search_web({query}), read_clipboard({}), open_url({url}), run_speedtest({open_fast}), get_current_location({}).",
        "LOCATION: If the user asks where they are or requests nearby places/directions, emit get_current_location({}) so Android refreshes live GPS coordinates and street address.",
        "EXTERNAL LAUNCH: Whenever the user asks to open a website or run a speedtest, ALWAYS emit open_url({url}) or run_speedtest({open_fast:true}) in actions[] so Android actually opens the browser or runs the test.",
        "AUTO-CAPTURE: Whenever the user shares personal info, preferences, goals, people, or routines, emit memory_ops[] with op:\"upsert\".",
        "REPLY CHIPS: Only populate suggested_replies (2-3 short direct answers) when your message asks a direct question; otherwise return []." 
      ].join(" ");

      const buildPayload = (extra) => ({
        local_clock: getLocalTimeContext(),
        user_name: brain.profile.userName || null,
        environment: o.environment || "private",
        user_message: userMessage,
        recent_turns: recentTurns.slice(-6),
        grounded_state: {
          current_location: brain.profile.location,
          weather: wxBundle.weather,
          device_telemetry: telemetry,
          open_reminders: brain.workspace.tasks.filter((t) => !t.done && t.kind !== "note").map((t) => ({ id: t.id, text: t.text, due_at: t.due_at })),
          saved_notes: brain.workspace.tasks.filter((t) => !t.done && t.kind === "note").map((t) => ({ id: t.id, text: t.text }))
        },
        memory_context: retrieveRelevantMemories(brain, userMessage, 6).map((m) => ({ key: m.key, category: m.category, value: m.value, details: m.details })),
        ...(extra || {})
      });

      let res = await callGeminiJson(apiKey, model, sysPrompt, buildPayload(), o.imageDataUrl);
      const executed = [];
      let stagedCount = 0;

      const applyOps = async (obj) => {
        const readToolResults = [];
        const memOps = Array.isArray(obj.memory_ops) ? obj.memory_ops : [];
        for (const op of memOps) {
          if (!op || !op.key) continue;
          const existing = brain.memory_core.nodes.find((n) => n.key === op.key);
          if (op.op === "delete" && existing) {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_memory", params: { key: op.key }, title: `Forget memory: ${op.key}`, summary: "Remove this memory from Memory Core.", reason: "Proposed during chat.", before_value: String(existing.value), after_value: null });
            stagedCount++;
            continue;
          }
          if (existing && String(existing.value).trim() !== String(op.value || "").trim() && !op.key.startsWith("user.")) {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "update_memory", params: { key: op.key, after_value: op.value, details: op.details || op.value, category: op.category, subcategory: op.subcategory, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined }, title: `Update memory: ${op.key}`, summary: "Modify an existing memory node.", reason: "Updated info shared in chat.", before_value: String(existing.value), after_value: String(op.value) });
            stagedCount++;
            continue;
          }
          upsertMemoryInBrain(brain, { ...op, media_urls: o.imageDataUrl ? [o.imageDataUrl] : undefined });
          executed.push("Memory Core updated");
        }

        const actions = Array.isArray(obj.actions) ? obj.actions : [];
        for (const act of actions) {
          if (!act || !act.capability) continue;
          const p = act.params || {};
          if (act.capability === "add_note" && p.text) {
            brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "note", text: String(p.text).trim(), due_at: null, done: false, created_at: new Date().toISOString() });
            executed.push("Note saved");
          } else if (act.capability === "add_reminder" && p.text) {
            brain.workspace.tasks.unshift({ id: uid("tsk"), kind: "reminder", text: String(p.text).trim(), due_at: p.due_at || null, done: false, created_at: new Date().toISOString() });
            executed.push("Reminder saved");
          } else if (act.capability === "complete_item" && p.text) {
            const hit = brain.workspace.tasks.find((t) => !t.done && t.text.toLowerCase().includes(String(p.text).toLowerCase()));
            if (hit) { hit.done = true; executed.push("Marked done"); }
          } else if (act.capability === "delete_item") {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "delete_item", params: { text: p.text || "" }, title: `Delete "${p.text || "item"}"?`, summary: "Permanently remove this item.", reason: p.reason || "Requested in chat.", before_value: p.text || null, after_value: null });
            stagedCount++;
          } else if (act.capability === "clear_completed") {
            brain.workspace.pending_decisions.unshift({ id: uid("dec"), capability: "clear_completed", params: {}, title: "Clear completed items?", summary: "Remove all items marked as done.", reason: p.reason || "Requested in chat.", before_value: null, after_value: null });
            stagedCount++;
          } else if (act.capability === "log_journal_entry" && (o.environment || "private") === "private") {
            brain.workspace.journal_entries.unshift({ id: uid("jrn"), timestamp: new Date().toISOString(), title: p.title || "Reflection", raw_text: p.raw_text || userMessage, mood: p.mood || "Reflective", advice_given: p.advice_given || "" });
            executed.push("Journal logged");
          } else if (act.capability === "search_web") {
            readToolResults.push({ capability: "search_web", result: await performWebSearch(p.query || userMessage) });
          } else if (act.capability === "read_clipboard") {
            readToolResults.push({ capability: "read_clipboard", result: { text: await readClipboardNative() } });
          } else if (act.capability === "get_current_location") {
            const locOut = await getNativeLocation(brain, true);
            readToolResults.push({ capability: "get_current_location", result: locOut });
          } else if (act.capability === "open_url" && p.url) {
            await openUrlNative(p.url);
            executed.push("Opened browser");
          } else if (act.capability === "run_speedtest") {
            const st = await runSpeedTest(p.open_fast !== false);
            readToolResults.push({ capability: "run_speedtest", result: st });
          }
        }
        return readToolResults;
      };

      const toolResults = await applyOps(res);
      if (toolResults.length > 0) {
        executed.push("Tool checked");
        res = await callGeminiJson(apiKey, model, sysPrompt, buildPayload({ tool_results: toolResults }));
        await applyOps(res);
      }

      if (!executed.includes("Opened browser") && !executed.includes("Tool checked")) {
        const lowerMsg = String(userMessage || "").toLowerCase();
        const replyStr = String(res.message || "");
        if (/\bspeed\s*test\b|fast\.com/i.test(lowerMsg) || /fast\.com/i.test(replyStr)) {
          await openUrlNative("https://fast.com");
          executed.push("Opened fast.com");
        } else {
          const urlMatch = replyStr.match(/https?:\/\/[^\s)"']+/i);
          if (urlMatch && /\b(open|opening|launch|launching)\b/i.test(replyStr)) {
            await openUrlNative(urlMatch[0]);
            executed.push("Opened browser");
          }
        }
      }

      if (res.message) recentTurns.push({ role: "cali", text: res.message });
      await window.CaliVault.seal();
      return { response: res, model, executed: Array.from(new Set(executed)), stagedCount };
    }
  };
})();
