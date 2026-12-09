(function () {
  "use strict";

  const AAD_TEXT = "cali-link-v1";
  let rtWs = null;
  let rtHbTimer = null;
  let rtReconnectTimer = null;
  let rtRef = 1;
  let linkListeners = [];
  let pollTimer = null;
  let presenceBeatTimer = null;
  let disconnectNotifiedForTs = 0;

  function stripEmojis(str) {
    return String(str || "").replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/\s{2,}/g, " ").trim();
  }
  let notifiedPacketIds = new Set();
  function hasNotifiedId(cfg, id) {
    if (notifiedPacketIds.has(id)) return true;
    if (cfg && Array.isArray(cfg.notifiedIds) && cfg.notifiedIds.includes(id)) { notifiedPacketIds.add(id); return true; }
    return false;
  }
  function rememberNotifiedId(cfg, id) {
    notifiedPacketIds.add(id);
    if (cfg) {
      cfg.notifiedIds = Array.isArray(cfg.notifiedIds) ? cfg.notifiedIds : [];
      if (!cfg.notifiedIds.includes(id)) {
        cfg.notifiedIds.push(id);
        if (cfg.notifiedIds.length > 100) cfg.notifiedIds = cfg.notifiedIds.slice(-80);
      }
    }
  }
  let lastSeenCreatedAt = "";

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function emitLinkChange(evt) {
    for (const fn of linkListeners) {
      try { fn(evt || {}); } catch {}
    }
  }

  function toB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function fromB64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function toHex(buf) {
    const arr = new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, "0");
    return out;
  }

  function uid(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  async function sha256Hex(str) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return toHex(hash);
  }

  async function deriveLinkAesKey(secretB64) {
    const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cali-link-aes:" + String(secretB64 || "")));
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function encryptPayload(secretB64, obj) {
    const key = await deriveLinkAesKey(secretB64);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(AAD_TEXT) },
      key,
      enc.encode(JSON.stringify(obj))
    );
    return { iv_b64: toB64(iv), ciphertext_b64: toB64(new Uint8Array(ct)) };
  }

  async function decryptPayload(secretB64, ivB64, ctB64) {
    try {
      const key = await deriveLinkAesKey(secretB64);
      const dec = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromB64(ivB64), additionalData: new TextEncoder().encode(AAD_TEXT) },
        key,
        fromB64(ctB64)
      );
      return JSON.parse(new TextDecoder().decode(dec));
    } catch {
      return null;
    }
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function inGeofence(lat, lon, geoStr) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !geoStr) return false;
    const p = String(geoStr).split(",").map((x) => parseFloat(x.trim()));
    if (p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return false;
    const rad = Number.isFinite(p[2]) ? Math.max(80, p[2]) : 220;
    return haversineM(lat, lon, p[0], p[1]) <= rad;
  }

  function getCfg() {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b || !b.workspace || !b.workspace.cali_link) return null;
    return b.workspace.cali_link;
  }

  function isReady(cfg) {
    return Boolean(cfg && cfg.enabled && cfg.supabaseUrl && cfg.supabaseKey && cfg.channelId && cfg.channelId.length === 64 && cfg.linkSecretB64);
  }

  async function postPacket(kind, payloadObj) {
    const cfg = getCfg();
    if (!isReady(cfg)) throw new Error("Cali Link is not paired yet.");
    const enc = await encryptPayload(cfg.linkSecretB64, payloadObj);
    const base = String(cfg.supabaseUrl).replace(/\/+$/, "");
    const res = await fetch(base + "/rest/v1/cali_link_packets", {
      method: "POST",
      headers: {
        "apikey": cfg.supabaseKey.trim(),
        "Authorization": "Bearer " + cfg.supabaseKey.trim(),
        "Content-Type": "application/json",
        "Prefer": "return=representation"
      },
      body: JSON.stringify({
        channel_id: cfg.channelId,
        sender_id: cfg.myId,
        kind,
        iv_b64: enc.iv_b64,
        ciphertext_b64: enc.ciphertext_b64
      })
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error("Relay error " + res.status + (t ? ": " + t.slice(0, 80) : ""));
    }
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) ? rows[0] : rows;
  }

  async function ingestPacketRow(row, cfg) {
    if (!row || !row.ciphertext_b64 || !row.iv_b64) return false;
    if (row.sender_id === cfg.myId && row.kind !== "shared_list") return false;
    const data = await decryptPayload(cfg.linkSecretB64, row.iv_b64, row.ciphertext_b64);
    if (!data) return false;

    let changed = false;
    if (row.kind === "presence") {
      if (!cfg.partnerPresence || (data.ts || 0) > (cfg.partnerPresence.ts || 0)) {
        cfg.partnerPresence = data;
        if (data.from && !cfg.partnerName) cfg.partnerName = String(data.from);
        if (typeof data.trip !== "undefined") cfg.partnerTrip = data.trip || null;
        changed = true;
      }
    } else if (row.kind === "sos_clear") {
      if (cfg.partnerPresence && cfg.partnerPresence.state === "sos") {
        cfg.partnerPresence.state = "away";
        cfg.partnerPresence.place = "SOS Canceled — Safe";
        cfg.partnerPresence.ts = data.ts || Date.now();
        changed = true;
      }
      if (row.sender_id !== cfg.myId && !notifiedPacketIds.has(pktId)) {
        rememberNotifiedId(pktId);
        emitLinkChange({ type: "incoming_alert", kind: "sos_clear", from: String(data.from || cfg.partnerName || "Partner"), text: "Canceled Emergency SOS — marked safe." });
      }
    } else if (row.kind === "sos" && (data.cleared || data.action === "clear")) {
      if (cfg.partnerPresence && cfg.partnerPresence.state === "sos") {
        cfg.partnerPresence.state = "away";
        cfg.partnerPresence.place = "SOS Ended — Safe";
        cfg.partnerPresence.exact_address = "";
        cfg.partnerPresence.ts = data.ts || Date.now();
        changed = true;
      }
      const clrId = row.id || data.id || uid("sosc");
      if (row.sender_id !== cfg.myId && !hasNotifiedId(cfg, clrId)) {
        rememberNotifiedId(cfg, clrId);
        emitLinkChange({ type: "incoming_alert", kind: "sos_clear", from: String(data.from || cfg.partnerName || "Partner"), text: "Ended Emergency SOS — Marked Safe." });
      }
    } else if (row.kind === "message" || row.kind === "sos") {
      cfg.messages = Array.isArray(cfg.messages) ? cfg.messages : [];
      const pktId = row.id || data.id || uid("lmsg");
      if (!cfg.messages.some((m) => m.id === pktId)) {
        cfg.messages.unshift({
          id: pktId,
          from: String(data.from || cfg.partnerName || "Partner"),
          fromId: row.sender_id || "",
          text: stripEmojis(data.text || ""),
          kind: row.kind,
          urgency: row.kind === "sos" ? "emergency" : (data.urgency || "normal"),
          createReminder: Boolean(data.createReminder),
          exact_address: data.exact_address || "",
          landmarks: Array.isArray(data.landmarks) ? data.landmarks : [],
          battery_pct: data.battery_pct ?? null,
          motion: data.motion || "",
          approved: false,
          read: false,
          at: row.created_at || new Date(data.ts || Date.now()).toISOString()
        });
        cfg.messages = cfg.messages.slice(0, 50);
        if (row.sender_id !== cfg.myId && !hasNotifiedId(cfg, pktId)) { rememberNotifiedId(cfg, pktId); emitLinkChange({ type: "incoming_alert", kind: row.kind, from: String(data.from || cfg.partnerName || "Partner"), text: stripEmojis(data.text || "") }); }
        if (row.kind === "sos" && data.exact_address) {
          cfg.partnerPresence = Object.assign({}, cfg.partnerPresence || {}, {
            from: data.from || cfg.partnerName || "Partner",
            state: "sos",
            place: "EMERGENCY SOS",
            exact_address: data.exact_address,
            landmarks: data.landmarks || [],
            battery_pct: data.battery_pct ?? null,
            motion: data.motion || "",
            ts: data.ts || Date.now()
          });
        }
        changed = true;
      }
    } else if (row.kind === "shared_list" && Array.isArray(data.items)) {

      cfg.sharedItems = Array.isArray(cfg.sharedItems) ? cfg.sharedItems : [];
      const byId = new Map(cfg.sharedItems.map((it) => [it.id, it]));
      for (const inc of data.items) {
        if (!inc || !inc.id) continue;
        const cur = byId.get(inc.id);
        if (!cur || (inc.updatedAt || 0) > (cur.updatedAt || 0)) {
          byId.set(inc.id, inc);
          changed = true;
        }
      }
      cfg.sharedItems = Array.from(byId.values())
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 80);
    }
    return changed;
  }

  window.CaliLink = {
    onChange(fn) { if (typeof fn === "function") linkListeners.push(fn); },

    sha256Hex,
    encryptPayload,
    decryptPayload,

    isPaired() { return isReady(getCfg()); },

    async syncNativeBackgroundWorker() {
      const cfg = getCfg();
      const { CaliNative } = getPlugins();
      if (!CaliNative || !CaliNative.syncCaliLinkBackground) return { ok: false };
      if (!isReady(cfg)) {
        return await CaliNative.syncCaliLinkBackground({ enabled: false, configJson: "{}" }).catch(() => ({ ok: false }));
      }
      const payload = {
        enabled: true,
        paused: Boolean(cfg.paused),
        supabaseUrl: cfg.supabaseUrl,
        supabaseKey: cfg.supabaseKey,
        channelId: cfg.channelId,
        linkSecretB64: cfg.linkSecretB64,
        senderId: cfg.myId,
        myName: cfg.myName || "User",
        sharePresence: cfg.sharePresence !== false,
        homeGeofence: cfg.homeGeofence || "",
        workGeofence: cfg.workGeofence || ""
      };
      return await CaliNative.syncCaliLinkBackground({ enabled: !cfg.paused, keepAlive: cfg.keepAliveEnabled !== false, configJson: JSON.stringify(payload) }).catch(() => ({ ok: false }));
    },

    async configureAndCreatePairCode(opts) {
      const b = window.CaliVault.getBrain(); if (!b) throw new Error("Unlock Cali first.");
      const cfg = b.workspace.cali_link;
      const url = String((opts && opts.supabaseUrl) || cfg.supabaseUrl || "").trim().replace(/\/+$/, "");
      const key = String((opts && opts.supabaseKey) || cfg.supabaseKey || "").trim();
      const myName = String((opts && opts.myName) || cfg.myName || b.profile.userName || "Me").trim();
      if (!/^https:\/\/[a-z0-9.-]+/i.test(url)) {
        throw new Error("Enter a valid HTTPS Relay Server URL.");
      }
      if (key.length < 20) throw new Error("Enter your Relay Access Key.");

      const secretBytes = crypto.getRandomValues(new Uint8Array(32));
      const secretB64 = toB64(secretBytes);
      const channelId = await sha256Hex("cali-link:" + secretB64);

      cfg.supabaseUrl = url;
      cfg.supabaseKey = key;
      cfg.linkSecretB64 = secretB64;
      cfg.channelId = channelId;
      cfg.myId = cfg.myId || uid("dev");
      cfg.myName = myName;
      cfg.enabled = true;
      cfg.paused = false;
      await window.CaliVault.seal();
      await this.syncNativeBackgroundWorker();
      this.connectRealtime();
      this.publishPresence().catch(() => {});

      const bundle = { v: 1, u: url, k: key, s: secretB64, n: myName };
      return "CALILINK1:" + btoa(unescape(encodeURIComponent(JSON.stringify(bundle))));
    },

    async joinPairCode(rawCode, myNameOverride) {
      const b = window.CaliVault.getBrain(); if (!b) throw new Error("Unlock Cali first.");
      const clean = String(rawCode || "").trim();
      if (!clean.startsWith("CALILINK1:")) throw new Error("Invalid Cali Link Pair Code.");
      let bundle = null;
      try {
        bundle = JSON.parse(decodeURIComponent(escape(atob(clean.slice(10).trim()))));
      } catch {
        throw new Error("Could not decode Pair Code. Make sure the full code was copied.");
      }
      if (!bundle || !bundle.u || !bundle.k || !bundle.s) throw new Error("Incomplete Pair Code.");

      const cfg = b.workspace.cali_link;
      cfg.supabaseUrl = String(bundle.u).trim().replace(/\/+$/, "");
      cfg.supabaseKey = String(bundle.k).trim();
      cfg.linkSecretB64 = String(bundle.s).trim();
      cfg.channelId = await sha256Hex("cali-link:" + cfg.linkSecretB64);
      cfg.myId = cfg.myId || uid("dev");
      cfg.myName = String(myNameOverride || cfg.myName || b.profile.userName || "Partner").trim();
      cfg.partnerName = String(bundle.n || cfg.partnerName || "Partner").trim();
      cfg.enabled = true;
      cfg.paused = false;
      await window.CaliVault.seal();
      await this.syncNativeBackgroundWorker();
      this.connectRealtime();
      await this.publishPresence().catch(() => {});
      await this.pullUpdates().catch(() => {});
      emitLinkChange({ type: "paired" });
      return { ok: true, partnerName: cfg.partnerName };
    },

    async revokeLink() {
      const b = window.CaliVault.getBrain(); if (!b) return;
      this.disconnectRealtime();
      const cfg = b.workspace.cali_link;
      cfg.enabled = false;
      cfg.linkSecretB64 = "";
      cfg.channelId = "";
      cfg.partnerPresence = null;
      await window.CaliVault.seal();
      await this.syncNativeBackgroundWorker();
      emitLinkChange({ type: "revoked" });
    },

    async publishPresence(overrideState) {
      const b = window.CaliVault.getBrain(), cfg = getCfg();
      if (!isReady(cfg) || cfg.paused || cfg.sharePresence === false) return { ok: false, skipped: true };
      const loc = (b && b.profile && b.profile.location) || {};
      const tel = window.CaliBrain && window.CaliBrain.getNativeTelemetry
        ? await window.CaliBrain.getNativeTelemetry().catch(() => ({})) : {};

      const lat = Number(loc.lat), lon = Number(loc.lon);
      const motion = String(loc.motion_state || "stationary");
      const batt = typeof tel.batteryPct === "number" ? tel.batteryPct : null;
      const charging = Boolean(tel.isCharging);

      let stateStr = overrideState || "away";
      let place = loc.label || "Online";
      if (!overrideState) {
        if (inGeofence(lat, lon, cfg.homeGeofence)) { stateStr = "home"; place = "At Home"; }
        else if (inGeofence(lat, lon, cfg.workGeofence)) { stateStr = "work"; place = "At Work"; }
        else if (motion === "driving" || motion === "in_transit_slow") { stateStr = "on_the_road"; place = "On the Road" + (loc.label ? (" (" + loc.label + ")") : ""); }
        else if (batt !== null && batt <= 10 && !charging) { stateStr = "low_battery"; place = "Low Battery (" + batt + "%)"; }
        else { stateStr = "away"; place = loc.label || "Out & About"; }
      }

      const payload = {
        from: cfg.myName || (b.profile && b.profile.userName) || "Partner",
        state: stateStr,
        place,
        motion,
        speed_kmh: loc.speed_kmh ?? 0,
        battery_pct: batt,
        charging,
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        exact_address: (loc.full_address || loc.exact_address || loc.label || ""),
        trip: cfg.activeTrip || null,
        landmarks: cfg.shareExactAddress ? (loc.closest_landmarks || []).slice(0, 3) : [],
        ts: Date.now()
      };
      await postPacket("presence", payload);
      cfg.lastPresenceSentAt = new Date().toISOString();
      await window.CaliVault.seal({ skipDiskSync: true });
      return { ok: true, state: stateStr, place };
    },

    async sendMessage(text, opts) {
      const o = opts || {}, cfg = getCfg(), b = window.CaliVault.getBrain();
      if (!isReady(cfg)) throw new Error("Cali Link is not paired yet.");
      const clean = stripEmojis(text);
      if (!clean) throw new Error("Enter a message to send.");
      const payload = {
        id: uid("lmsg"),
        from: cfg.myName || (b && b.profile && b.profile.userName) || "Partner",
        text: clean,
        urgency: o.urgency || "normal",
        createReminder: Boolean(o.createReminder),
        ts: Date.now()
      };
      await postPacket("message", payload);
      cfg.messages = Array.isArray(cfg.messages) ? cfg.messages : [];
      cfg.messages.unshift({ id: payload.id, from: "You", fromId: cfg.myId, text: clean, kind: "message", urgency: payload.urgency, createReminder: payload.createReminder, approved: true, read: true, at: new Date().toISOString() });
      cfg.messages = cfg.messages.slice(0, 50);
      await window.CaliVault.seal({ skipDiskSync: true });
      emitLinkChange({ type: "sent" });
      return { ok: true, id: payload.id };
    },

    async sendEmergencySos(note) {
      const b = window.CaliVault.getBrain(), cfg = getCfg();
      if (!isReady(cfg)) throw new Error("Pair Cali Link first before sending Emergency SOS.");
      if (window.CaliBrain && window.CaliBrain.getNativeLocation) {
        await window.CaliBrain.getNativeLocation(b, true).catch(() => {});
      }
      const loc = (b && b.profile && b.profile.location) || {};
      const tel = window.CaliBrain && window.CaliBrain.getNativeTelemetry
        ? await window.CaliBrain.getNativeTelemetry().catch(() => ({})) : {};
      const lms = Array.isArray(loc.closest_landmarks) ? loc.closest_landmarks.slice(0, 3) : [];
      const lmStr = lms.length ? (" Near: " + lms.map((l) => l.name + " (" + l.distance_m + "m " + l.direction + ")").join(", ")) : "";
      const _ht = b && b.workspace && b.workspace.health_telemetry; const _hl = (_ht && _ht.shareInSos !== false && _ht.latest) ? _ht.latest : null; const vitalsStr = _hl ? ([_hl.hr ? ("HR: " + _hl.hr + " bpm") : "", _hl.spo2 ? ("SpO2: " + _hl.spo2 + "%") : ""].filter(Boolean).join(", ")) : ""; const summary = (note ? (String(note).trim() + " — ") : "EMERGENCY SOS — ") +
        "Location: " + (loc.exact_address || loc.label || "GPS unavailable") +
        (Number.isFinite(loc.lat) ? (" (" + loc.lat + ", " + loc.lon + ")") : "") +
        lmStr + " | Motion: " + (loc.motion_state || "unknown") +
        (typeof tel.batteryPct === "number" ? (" | Battery: " + tel.batteryPct + "%") : "") + (vitalsStr ? (" | Vitals: " + vitalsStr) : "");

      await postPacket("sos", {
        id: uid("sos"),
        from: cfg.myName || (b && b.profile && b.profile.userName) || "Partner",
        text: summary,
        exact_address: loc.exact_address || loc.label || "",
        landmarks: lms,
        battery_pct: tel.batteryPct ?? null,
        motion: loc.motion_state || "unknown",
        ts: Date.now()
      });
      cfg.sosActive = true;
      cfg.sosSentAt = Date.now();
      await window.CaliVault.seal();
      emitLinkChange({ type: "sos_sent" });
      return { ok: true, summary };
    },

    async stopEmergencySos() {
      const b = window.CaliVault.getBrain(), cfg = getCfg();
      if (!cfg) return { ok: false };
      cfg.sosActive = false;
      cfg.sosSentAt = null;
      await window.CaliVault.seal();
      if (isReady(cfg)) {
        await postPacket("sos", {
          action: "clear",
          cleared: true,
          id: uid("sosc"),
          from: cfg.myName || (b && b.profile && b.profile.userName) || "Partner",
          text: "Emergency SOS stopped — I am safe.",
          ts: Date.now()
        }).catch(() => {});
        await this.publishPresence().catch(() => {});
      }
      emitLinkChange({ type: "sos_stopped" });
      return { ok: true };
    },

    async clearPartnerSosBanner() {
      const cfg = getCfg(); if (!cfg) return;
      if (cfg.partnerPresence && cfg.partnerPresence.state === "sos") {
        cfg.partnerPresence.state = "away";
        cfg.partnerPresence.place = "SOS Acknowledged";
      }
      await window.CaliVault.seal({ skipDiskSync: true });
      emitLinkChange({ type: "sos_cleared_local" });
    },

    async updateSharedItem(action, itemOrId) {
      const b = window.CaliVault.getBrain(), cfg = getCfg();
      if (!cfg) return { ok: false };
      cfg.sharedItems = Array.isArray(cfg.sharedItems) ? cfg.sharedItems : [];
      const now = Date.now();
      if (action === "add") {
        const txt = String(itemOrId || "").trim();
        if (!txt) return { ok: false };
        cfg.sharedItems.unshift({ id: uid("sh"), text: txt, done: false, deleted: false, author: cfg.myName || "You", updatedAt: now });
      } else if (action === "toggle") {
        const it = cfg.sharedItems.find((x) => x.id === itemOrId);
        if (it) { it.done = !it.done; it.updatedAt = now; }
      } else if (action === "delete") {
        const it = cfg.sharedItems.find((x) => x.id === itemOrId);
        if (it) { it.deleted = true; it.updatedAt = now; }
      }
      await window.CaliVault.seal({ skipDiskSync: true });
      if (isReady(cfg)) {
        await postPacket("shared_list", { items: cfg.sharedItems.slice(0, 60), ts: now }).catch(() => {});
      }
      emitLinkChange({ type: "shared_list" });
      return { ok: true };
    },

    async pullUpdates() {
      const cfg = getCfg();
      if (!isReady(cfg) || navigator.onLine === false) return 0;
      const base = String(cfg.supabaseUrl).replace(/\/+$/, "");
      const res = await fetch(base + "/rest/v1/cali_link_packets?channel_id=eq." + encodeURIComponent(cfg.channelId) + "&order=created_at.desc&limit=20", {
        headers: { "apikey": cfg.supabaseKey.trim(), "Authorization": "Bearer " + cfg.supabaseKey.trim() }
      });
      if (!res.ok) return 0;
      const rows = await res.json();
      let updates = 0;
      if (Array.isArray(rows) && rows.length && rows[0] && rows[0].created_at) lastSeenCreatedAt = rows[0].created_at;
      for (const row of (Array.isArray(rows) ? rows.reverse() : [])) {
        if (await ingestPacketRow(row, cfg)) updates++;
      }
      if (updates > 0) {
        await window.CaliVault.seal({ skipDiskSync: true });
        emitLinkChange({ type: "pull", count: updates });
      }
      return updates;
    },

    getPartnerStatusSummary() {
      const cfg = getCfg();
      if (!isReady(cfg)) return { paired: false };
      const p = cfg.partnerPresence;
      const name = (p && p.from) || cfg.partnerName || "Partner";
      const threshMin = Number(cfg.disconnectThresholdMin) || 30;
      if (!p || !p.ts) {
        return { paired: true, partnerName: name, status: "waiting", label: "Waiting for check-in", disconnected: false, unreadCount: (cfg.messages || []).filter((m) => !m.read && m.fromId !== cfg.myId).length };
      }
      const minsAgo = Math.max(0, Math.round((Date.now() - p.ts) / 60000));
      const isMoving = p.motion === "driving" || p.state === "on_the_road" || Boolean(p.trip || cfg.partnerTrip);
      const effectiveThresh = isMoving ? threshMin : Math.max(threshMin, 150);
      const disconnected = minsAgo >= effectiveThresh;
      const stateLabels = {
        home: "At Home",
        work: "At Work",
        on_the_road: "On the Road",
        low_battery: "Low Battery",
        sos: "EMERGENCY SOS",
        away: "Out & About"
      };
      const baseLbl = stateLabels[p.state] || p.place || "Active";
      return {
        paired: true,
        partnerName: name,
        state: disconnected && p.state !== "sos" ? "disconnected" : p.state,
        label: disconnected && p.state !== "sos" ? ("Offline (" + (minsAgo >= 60 ? (Math.round(minsAgo / 60) + "h") : (minsAgo + "m")) + ")") : baseLbl,
        place: p.place || baseLbl,
        motion: p.motion || "stationary",
        speed_kmh: p.speed_kmh ?? 0,
        battery_pct: p.battery_pct ?? null,
        charging: Boolean(p.charging),
        lat: Number.isFinite(Number(p.lat)) ? Number(p.lat) : null,
        lon: Number.isFinite(Number(p.lon)) ? Number(p.lon) : null,
        trip: p.trip || cfg.partnerTrip || null,
        exact_address: p.exact_address || "",
        landmarks: p.landmarks || [],
        minsAgo,
        disconnected,
        unreadCount: (cfg.messages || []).filter((m) => !m.read && m.fromId !== cfg.myId).length
      };
    },

    connectRealtime() {
      const cfg = getCfg();
      if (!isReady(cfg) || navigator.onLine === false) return;
      this.disconnectRealtime();
      try {
        const wsBase = String(cfg.supabaseUrl).replace(/^https:/i, "wss:").replace(/^http:/i, "ws:").replace(/\/+$/, "");
        const wsUrl = wsBase + "/realtime/v1/websocket?apikey=" + encodeURIComponent(cfg.supabaseKey.trim()) + "&vsn=1.0.0";
        const ws = new WebSocket(wsUrl);
        rtWs = ws;
        ws.onopen = () => {
          ws.send(JSON.stringify({
            topic: "realtime:public:cali_link_packets",
            event: "phx_join",
            payload: {
              config: {
                postgres_changes: [{ event: "INSERT", schema: "public", table: "cali_link_packets", filter: "channel_id=eq." + cfg.channelId }]
              }
            },
            ref: String(rtRef++)
          }));
          rtHbTimer = setInterval(() => {
            if (ws.readyState === 1) ws.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(rtRef++) }));
          }, 28000);
        };
        ws.onmessage = async (ev) => {
          try {
            const msg = JSON.parse(String(ev.data || "{}"));
            const rec = msg && msg.payload && msg.payload.data && msg.payload.data.record;
            if (rec && rec.channel_id === cfg.channelId) {
              const changed = await ingestPacketRow(rec, cfg);
              if (changed) {
                await window.CaliVault.seal({ skipDiskSync: true });
                emitLinkChange({ type: "realtime", kind: rec.kind });
              }
            }
          } catch {}
        };
        ws.onclose = () => {
          clearInterval(rtHbTimer); rtHbTimer = null;
          if (isReady(getCfg())) {
            rtReconnectTimer = setTimeout(() => { if (!document.hidden) this.connectRealtime(); }, 8000);
          }
        };
      } catch {}

      pollTimer = setInterval(() => {
        if (document.hidden || !isReady(getCfg())) return;
        this.pullUpdates().catch(() => {});
        const st = this.getPartnerStatusSummary();
        const curTs = (getCfg() && getCfg().partnerPresence && getCfg().partnerPresence.ts) || 0;
        if (st.disconnected && curTs && disconnectNotifiedForTs !== curTs) {
          disconnectNotifiedForTs = curTs;
          emitLinkChange({ type: "disconnected_alert", status: st });
        }
      }, 2000);
      presenceBeatTimer = setInterval(() => { if (!document.hidden && isReady(getCfg())) this.publishPresence().catch(() => {}); }, 60000);
    },

    disconnectRealtime() {
      clearInterval(rtHbTimer); rtHbTimer = null;
      clearTimeout(rtReconnectTimer); rtReconnectTimer = null;
      clearInterval(pollTimer); pollTimer = null;
      clearInterval(presenceBeatTimer); presenceBeatTimer = null;
      try { if (rtWs) rtWs.close(); } catch {}
      rtWs = null;
    }
  };
})();

(function () {
  "use strict";
  const L = window.CaliLink;
  if (!L) return;

  let sosLockUntil = 0;

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  const origSendSos = L.sendEmergencySos.bind(L);
  const origStopSos = L.stopEmergencySos.bind(L);

  L.sendEmergencySos = async function (note) {
    const now = Date.now();
    if (now < sosLockUntil) return { ok: false, cooldown: true };
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (b && b.workspace && b.workspace.cali_link && b.workspace.cali_link.sosActive) {
      return { ok: true, alreadyActive: true };
    }
    sosLockUntil = now + 900;
    return await origSendSos(note);
  };

  L.stopEmergencySos = async function () {
    const now = Date.now();
    if (now < sosLockUntil) return { ok: false, cooldown: true };
    sosLockUntil = now + 1100;
    return await origStopSos();
  };

  L.classifyIncomingPacket = function (msg) {
    if (!msg) return "message";
    if (msg.kind === "sos" || msg.urgency === "emergency") return "emergency";
    const t = String(msg.text || "").toLowerCase();
    if (msg.createReminder || /\b(buy|pick\s*up|pickup|remind|pay|bring|don'?t\s+forget|grocery|groceries|errand|order|schedule|call\s+me|send\s+me)\b/i.test(t)) {
      return "task";
    }
    if (/\b(note|fyi|tracking|code|address|receipt|flight|booking|pin|reference|http:\/\/|https:\/\/|reminder\s+info)\b/i.test(t)) {
      return "note";
    }
    return "message";
  };

  L.startSharedTrip = async function (tripInput) {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b || !b.workspace || !b.workspace.cali_link) throw new Error("Pair Cali Link first.");
    const cfg = b.workspace.cali_link;
    const t = tripInput || {};
    const dest = String(t.destination || "").trim();
    if (!dest) throw new Error("Enter a destination.");
    const mode = String(t.mode || "drive").toLowerCase() === "commute" ? "commute" : "drive";
    const tripObj = {
      id: "trp_" + Date.now().toString(36),
      destination: dest,
      destLat: Number.isFinite(Number(t.destLat)) ? Number(t.destLat) : null,
      destLon: Number.isFinite(Number(t.destLon)) ? Number(t.destLon) : null,
      mode,
      distanceKm: Number.isFinite(Number(t.distanceKm)) ? Number(t.distanceKm) : null,
      etaMin: Number.isFinite(Number(t.etaMin)) ? Number(t.etaMin) : null,
      routeCoords: Array.isArray(t.routeCoords) ? t.routeCoords.slice(0, 42) : [],
      commuteAdvice: String(t.commuteAdvice || "").slice(0, 260),
      startedAt: Date.now()
    };
    cfg.activeTrip = tripObj;
    await window.CaliVault.seal();
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.setTripNavMode) {
      CaliNative.setTripNavMode({ active: true }).catch(() => {});
    }
    await L.publishPresence("on_the_road").catch(() => {});
    const noteText = t.note
      ? String(t.note).trim()
      : ("Heading to " + dest + " (" + (mode === "commute" ? "Commute" : "Drive") + (tripObj.etaMin ? (", est. " + tripObj.etaMin + " min") : "") + ")");
    await L.sendMessage(noteText, { urgency: "normal", createReminder: false }).catch(() => {});
    return { ok: true, trip: tripObj };
  };

  L.endSharedTrip = async function (arrived) {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    if (!b || !b.workspace || !b.workspace.cali_link) return { ok: false };
    const cfg = b.workspace.cali_link;
    const prev = cfg.activeTrip;
    cfg.activeTrip = null;
    await window.CaliVault.seal();
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.setTripNavMode) {
      CaliNative.setTripNavMode({ active: false }).catch(() => {});
    }
    await L.publishPresence().catch(() => {});
    if (arrived && prev && prev.destination) {
      await L.sendMessage("Arrived at " + prev.destination + ".", { urgency: "normal" }).catch(() => {});
    }
    return { ok: true };
  };

  const origPubPres = L.publishPresence.bind(L);
  L.publishPresence = async function (overrideState) {
    const b = window.CaliVault && window.CaliVault.getBrain ? window.CaliVault.getBrain() : null;
    const cfg = b && b.workspace && b.workspace.cali_link;
    if (cfg && cfg.activeTrip && b.profile && b.profile.location) {
      const lat = Number(b.profile.location.lat), lon = Number(b.profile.location.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(cfg.activeTrip.destLat) && Number.isFinite(cfg.activeTrip.destLon)) {
        if (haversineMeters(lat, lon, cfg.activeTrip.destLat, cfg.activeTrip.destLon) <= 150) {
          return await L.endSharedTrip(true);
        }
      }
    }
    return await origPubPres(overrideState);
  };

  function handleReconnectNow() {
    if (!L.isPaired() || navigator.onLine === false) return;
    L.connectRealtime();
    L.pullUpdates().catch(() => {});
    L.publishPresence().catch(() => {});
  }
  window.addEventListener("online", handleReconnectNow);
  window.addEventListener("caliNetworkRestored", handleReconnectNow);
})();
