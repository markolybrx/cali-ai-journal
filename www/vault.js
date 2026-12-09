(function () {
  "use strict";

  const DB_NAME = "cali_vault_store";
  const STORE_NAME = "vaults";
  const RECORD_KEY = "primary";
  const BACKUP_PATH = "Cali/cali-vault.enc.json";
  const SYNC_PING_KEY = "cali_vault_sync_ping";
  const ITERATIONS = 600000;
  const AAD_TEXT = "cali-vault-v1";

  let ramKey = null;
  let ramSaltB64 = null;
  let ramBrain = null;
  let ramPassphrase = null;
  let lastEnvelopeUpdatedAt = "";
  let lastAppliedFlagSecure = null;
  let diskSyncTimer = null;
  let syncListeners = [];
  let lastBackupStatus = { ok: false, path: "Documents/Cali/cali-vault.enc.json", at: null, error: null };

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function uid(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 10);
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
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

  async function deriveAesKey(passphrase, saltBytes, iters) {
    const enc = new TextEncoder();
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: iters || ITERATIONS, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function applyNativeFlagSecure(enabled) {
    const next = Boolean(enabled);
    if (lastAppliedFlagSecure === next) return;
    lastAppliedFlagSecure = next;
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.setPrivacyShield) {
      try { await CaliNative.setPrivacyShield({ enabled: next }); } catch {}
    }
  }

  async function syncBackupToAndroidStorage(env) {
    const { Filesystem } = getPlugins();
    if (!Filesystem || !Filesystem.writeFile) return lastBackupStatus;
    const jsonText = JSON.stringify(env, null, 2) + "\n";
    try {
      const res = await Filesystem.writeFile({
        path: BACKUP_PATH,
        data: jsonText,
        directory: "DOCUMENTS",
        encoding: "utf8",
        recursive: true
      });
      lastBackupStatus = { ok: true, path: "Documents/Cali/cali-vault.enc.json", uri: res && res.uri ? res.uri : null, at: new Date().toISOString(), error: null };
      return lastBackupStatus;
    } catch (err) {
      try {
        const fb = await Filesystem.writeFile({
          path: BACKUP_PATH,
          data: jsonText,
          directory: "DATA",
          encoding: "utf8",
          recursive: true
        });
        lastBackupStatus = { ok: true, path: "AppData/Cali/cali-vault.enc.json", uri: fb && fb.uri ? fb.uri : null, at: new Date().toISOString(), error: null };
        return lastBackupStatus;
      } catch (err2) {
        lastBackupStatus = { ok: false, path: "Documents/Cali/cali-vault.enc.json", uri: null, at: new Date().toISOString(), error: err2 && err2.message ? err2.message : String(err) };
        return lastBackupStatus;
      }
    }
  }

  function scheduleDebouncedDiskSync(env, immediate) {
    if (diskSyncTimer) { clearTimeout(diskSyncTimer); diskSyncTimer = null; }
    if (immediate) return syncBackupToAndroidStorage(env);
    diskSyncTimer = setTimeout(() => {
      diskSyncTimer = null;
      syncBackupToAndroidStorage(env).catch(() => {});
    }, 1500);
    return Promise.resolve(lastBackupStatus);
  }

  function defaultFlows() {
    return [
      { id: "flow_home_pc", name: "Home Arrival -> Wake PC", enabled: false, triggerType: "wifi_ssid", triggerValue: "", actionType: "wake_lan", actionValue: "", lastRunAt: null },
      { id: "flow_low_batt", name: "Low Battery (<20%) -> Stealth & Quiet", enabled: false, triggerType: "battery_below", triggerValue: "20", actionType: "stealth_quiet", actionValue: "", lastRunAt: null },
      { id: "flow_nfc_desk", name: "NFC Desk Tag -> Voice Mode", enabled: false, triggerType: "nfc_tag", triggerValue: "desk", actionType: "open_voice", actionValue: "", lastRunAt: null }
    ];
  }

  function createThread(title) {
    const now = new Date().toISOString();
    return {
      id: uid("cht"),
      title: String(title || "New Chat").trim().slice(0, 48) || "New Chat",
      messages: [],
      createdAt: now,
      updatedAt: now
    };
  }

  function createDefaultBrain(seed) {
    const s = seed && typeof seed === "object" ? seed : {};
    const firstChat = createThread("General Chat");
    return {
      keys: {
        K0: s.apiKey || "",
        pool: [],
        github_pat: "",
        emergencyProvider: {
          enabled: false,
          name: "OpenAI-Compatible",
          baseUrl: "https://api.groq.com/openai/v1",
          apiKey: "",
          model: "llama-3.3-70b-versatile"
        },
        localLlm: {
          enabled: false,
          preferOffline: false,
          baseUrl: "http://127.0.0.1:8080/v1",
          model: "local-gguf",
          apiKey: ""
        }
      },
      profile: {
        userName: s.userName || "",
        languagePref: ["English", "Filipino", "Taglish"].includes(s.languagePref) ? s.languagePref : "English",
        onboardingComplete: Boolean(s.userName),
        location: { lat: 14.6760, lon: 121.0437, label: s.locationLabel || "My City", exact_address: "", accuracy_m: null, source: "default", updated_at: null },
        models: {
          chatPrimary: "",
          chatSecondary: "",
          coderPrimary: "",
          coderTwoPass: true,
          voicePrimary: "",
          voiceSecondary: "",
          availableChat: [],
          availableVoice: [],
          lastSyncedAt: null
        },
        prefs: {
          theme: "stenn",
          accent: "violet",
          visualStyle: "ferrofluid",
          paletteId: "stenn",
          quietHours: false,
          autoLockSec: 0,
          haptics: true,
          wakeLock: false,
          autoBackup: true,
          biometricEnabled: false,
          privacyShieldMode: "off",
          privacyShield: false,
          floatingOrbEnabled: false,
          cinemaStealthAuto: true,
          keepBridgeWhileLocked: false,
          sightDefaultMode: "guide",
          reducedMotion: "auto",
          textScale: "normal",
          highContrast: false
        }
      },
      self_model: {
        style_notes: "Warm, concise, observant, grounded, zero fluff.",
        active_focus: [],
        lessons_learned: [],
        last_reflection: "",
        last_dream_at: null,
        total_learned_count: 0,
        updated_at: null
      },
      memory_core: { nodes: [], edges: [], standing_rules: [] },
      workspace: {
        tasks: [],
        pending_decisions: [],
        journal_entries: [],
        artifacts: [],
        research_jobs: [],
        flows: defaultFlows(),
        lanDevices: [],
        watchers: [],
        watcherBgEnabled: false,
        watcherIntervalMin: 30,
        skills: [],
        chats: [firstChat],
        activeChatId: firstChat.id
      },
      extended_brains: { coo_brain: {}, agent_brains: {}, projects: [] }
    };
  }

  function normalizeBrain(parsed) {
    const def = createDefaultBrain();
    const src = parsed && typeof parsed === "object" ? parsed : {};
    const k = src.keys && typeof src.keys === "object" ? src.keys : {};
    const p = src.profile && typeof src.profile === "object" ? src.profile : {};
    const loc = p.location && typeof p.location === "object" ? p.location : {};
    const mod = p.models && typeof p.models === "object" ? p.models : {};
    const pref = p.prefs && typeof p.prefs === "object" ? p.prefs : {};
    const sm = src.self_model && typeof src.self_model === "object" ? src.self_model : {};
    const mc = src.memory_core && typeof src.memory_core === "object" ? src.memory_core : {};
    const ws = src.workspace && typeof src.workspace === "object" ? src.workspace : {};
    const ext = src.extended_brains && typeof src.extended_brains === "object" ? src.extended_brains : {};

    const nodes = Array.isArray(mc.nodes) ? mc.nodes : [];
    for (const n of nodes) {
      if (n && n.scope !== "shared" && n.scope !== "personal") {
        n.scope = (n.category === "goals" || n.category === "rules") ? "shared" : "personal";
      }
    }

    const artifacts = Array.isArray(ws.artifacts) ? ws.artifacts : [];
    for (const a of artifacts) {
      if (a && !Array.isArray(a.history)) a.history = [];
    }

    let chats = Array.isArray(ws.chats) && ws.chats.length ? ws.chats : def.workspace.chats;
    chats = chats.slice(0, 30).map((c) => ({
      id: c.id || uid("cht"),
      title: String(c.title || "Chat").slice(0, 48),
      messages: Array.isArray(c.messages) ? c.messages.slice(-100) : [],
      createdAt: c.createdAt || new Date().toISOString(),
      updatedAt: c.updatedAt || new Date().toISOString()
    }));
    const activeChatId = chats.some((c) => c.id === ws.activeChatId) ? ws.activeChatId : chats[0].id;

    const skills = Array.isArray(ws.skills) ? ws.skills : [];
    const agentBrains = ext.agent_brains && typeof ext.agent_brains === "object" ? ext.agent_brains : {};
    agentBrains.installed_skills = skills.map((sk) => ({
      slug: sk.slug, name: sk.name, division: sk.division, sourceUrl: sk.sourceUrl || ""
    }));

    const shieldMode = ["off", "sensitive", "always"].includes(pref.privacyShieldMode) ? pref.privacyShieldMode : "off";

    return {
      keys: {
        K0: typeof k.K0 === "string" ? k.K0 : "",
        pool: Array.isArray(k.pool) ? k.pool.map(String).filter(Boolean) : [],
        github_pat: typeof k.github_pat === "string" ? k.github_pat : "",
        emergencyProvider: Object.assign({}, def.keys.emergencyProvider, k.emergencyProvider || {}),
        localLlm: Object.assign({}, def.keys.localLlm, k.localLlm || {}),
        gistSync: (k.gistSync && typeof k.gistSync === "object") ? k.gistSync : { token: "", gistId: "", lastSyncAt: null }
      },
      profile: {
        userName: typeof p.userName === "string" ? p.userName : "",
        languagePref: (() => { const raw = typeof p.languagePref === "string" ? p.languagePref.trim() : ""; if (raw === "Filipino" || raw === "Tagalog") return "Filipino"; if (raw === "Taglish") return "Taglish"; return "English"; })(),
        onboardingComplete: typeof p.onboardingComplete === "boolean" ? p.onboardingComplete : Boolean(p.userName),
        location: {
          lat: Number.isFinite(Number(loc.lat)) ? Number(loc.lat) : def.profile.location.lat,
          lon: Number.isFinite(Number(loc.lon)) ? Number(loc.lon) : def.profile.location.lon,
          label: typeof loc.label === "string" && loc.label.trim() ? loc.label : def.profile.location.label,
          exact_address: typeof loc.exact_address === "string" ? loc.exact_address : "",
          accuracy_m: Number.isFinite(Number(loc.accuracy_m)) ? Number(loc.accuracy_m) : null,
          source: typeof loc.source === "string" ? loc.source : "default",
          updated_at: typeof loc.updated_at === "string" ? loc.updated_at : null
        },
        models: {
          chatPrimary: typeof mod.chatPrimary === "string" ? mod.chatPrimary.trim() : (typeof mod.chat === "string" ? mod.chat.trim() : ""),
          chatSecondary: typeof mod.chatSecondary === "string" ? mod.chatSecondary.trim() : "",
          coderPrimary: typeof mod.coderPrimary === "string" ? mod.coderPrimary.trim() : "",
          coderTwoPass: mod.coderTwoPass !== false,
          voicePrimary: typeof mod.voicePrimary === "string" ? mod.voicePrimary.trim() : (typeof mod.liveVoice === "string" ? mod.liveVoice.trim() : ""),
          voiceSecondary: typeof mod.voiceSecondary === "string" ? mod.voiceSecondary.trim() : "",
          availableChat: Array.isArray(mod.availableChat) ? mod.availableChat : [],
          availableVoice: Array.isArray(mod.availableVoice) ? mod.availableVoice : [],
          lastSyncedAt: typeof mod.lastSyncedAt === "string" ? mod.lastSyncedAt : null
        },
        prefs: {
          theme: typeof pref.theme === "string" ? pref.theme : "stenn",
          accent: typeof pref.accent === "string" ? pref.accent : "violet",
          visualStyle: ["ferrofluid", "chladni", "horizon", "calicore"].includes(pref.visualStyle) ? pref.visualStyle : "ferrofluid",
          paletteId: typeof pref.paletteId === "string" && pref.paletteId.trim() ? pref.paletteId.trim() : "stenn",
          quietHours: Boolean(pref.quietHours),
          autoLockSec: Number.isFinite(Number(pref.autoLockSec)) ? Number(pref.autoLockSec) : 0,
          haptics: pref.haptics !== false,
          wakeLock: Boolean(pref.wakeLock),
          autoBackup: pref.autoBackup !== false,
          biometricEnabled: Boolean(pref.biometricEnabled),
          privacyShieldMode: shieldMode,
          privacyShield: shieldMode === "always",
          floatingOrbEnabled: Boolean(pref.floatingOrbEnabled),
          cinemaStealthAuto: pref.cinemaStealthAuto !== false,
          keepBridgeWhileLocked: Boolean(pref.keepBridgeWhileLocked),
          sightDefaultMode: pref.sightDefaultMode === "confirm" ? "confirm" : "guide",
          reducedMotion: ["auto", "on", "off"].includes(pref.reducedMotion) ? pref.reducedMotion : "auto",
          textScale: ["normal", "large", "xl"].includes(pref.textScale) ? pref.textScale : "normal",
          highContrast: Boolean(pref.highContrast),
          colorMode: pref.colorMode === "light" ? "light" : "dark",
          showContextPill: pref.showContextPill !== false,
          heartbeatEnabled: pref.heartbeatEnabled !== false,
          heartbeatStartHr: Number.isFinite(Number(pref.heartbeatStartHr)) ? Number(pref.heartbeatStartHr) : 7,
          heartbeatEndHr: Number.isFinite(Number(pref.heartbeatEndHr)) ? Number(pref.heartbeatEndHr) : 22,
          otaBaseUrl: typeof pref.otaBaseUrl === "string" ? pref.otaBaseUrl.trim() : "",
          releaseRepo: typeof pref.releaseRepo === "string" ? pref.releaseRepo.trim() : "",
          lockDeckEnabled: pref.lockDeckEnabled !== false,
          whisperMode: pref.whisperMode !== false,
          wakeWordEnabled: Boolean(pref.wakeWordEnabled),
          redactionShield: pref.redactionShield !== false,
          homeModules: Object.assign({ showLiveMap: true, showMediaStrip: true, showQuickDock: true, showLivePulse: false }, (pref.homeModules && typeof pref.homeModules === "object") ? pref.homeModules : {}),
          voiceOverlayStyle: ["living", "cadence", "halo"].includes(pref.voiceOverlayStyle) ? pref.voiceOverlayStyle : "living",
          widgetStyle: typeof pref.widgetStyle === "string" && pref.widgetStyle.trim() ? pref.widgetStyle.trim() : "unified"
        }
      },
      self_model: {
        style_notes: typeof sm.style_notes === "string" && sm.style_notes.trim() ? sm.style_notes : def.self_model.style_notes,
        active_focus: Array.isArray(sm.active_focus) ? sm.active_focus.map(String).slice(0, 8) : [],
        lessons_learned: Array.isArray(sm.lessons_learned) ? sm.lessons_learned.slice(0, 24) : [],
        last_reflection: typeof sm.last_reflection === "string" ? sm.last_reflection : "",
        last_dream_at: typeof sm.last_dream_at === "string" ? sm.last_dream_at : null,
        total_learned_count: Number.isFinite(Number(sm.total_learned_count)) ? Number(sm.total_learned_count) : 0,
        updated_at: typeof sm.updated_at === "string" ? sm.updated_at : null,
        coding_dna: Array.isArray(sm.coding_dna) ? sm.coding_dna : [],
        declined_patterns: Array.isArray(sm.declined_patterns) ? sm.declined_patterns : [],
        owner_summary: typeof sm.owner_summary === "string" ? sm.owner_summary : "",
        last_heartbeat_at: sm.last_heartbeat_at || null
      },
      memory_core: {
        nodes,
        edges: Array.isArray(mc.edges) ? mc.edges : [],
        standing_rules: Array.isArray(mc.standing_rules) ? mc.standing_rules : []
      },
      workspace: {
        tasks: Array.isArray(ws.tasks) ? ws.tasks : [],
        pending_decisions: Array.isArray(ws.pending_decisions) ? ws.pending_decisions : [],
        journal_entries: Array.isArray(ws.journal_entries) ? ws.journal_entries : [],
        artifacts,
        research_jobs: Array.isArray(ws.research_jobs) ? ws.research_jobs : [],
        flows: Array.isArray(ws.flows) ? ws.flows : defaultFlows(),
        lanDevices: Array.isArray(ws.lanDevices) ? ws.lanDevices : [],
        watchers: Array.isArray(ws.watchers) ? ws.watchers : [],
        watcherBgEnabled: Boolean(ws.watcherBgEnabled),
        watcherIntervalMin: Number.isFinite(Number(ws.watcherIntervalMin)) ? Number(ws.watcherIntervalMin) : 30,
        skills,
        chats,
        activeChatId,
          cali_link: (ws.cali_link && typeof ws.cali_link === "object") ? ws.cali_link : undefined,
        scheduled_tasks: Array.isArray(ws.scheduled_tasks) ? ws.scheduled_tasks : [],
        proactive_card: ws.proactive_card || null,
        automations: Array.isArray(ws.automations) ? ws.automations : [],
        cameras: Array.isArray(ws.cameras) ? ws.cameras : [],
        health_telemetry: (ws.health_telemetry && typeof ws.health_telemetry === "object") ? ws.health_telemetry : null
      },
      extended_brains: {
        coo_brain: ext.coo_brain && typeof ext.coo_brain === "object" ? ext.coo_brain : {},
        agent_brains: agentBrains,
        projects: Array.isArray(ext.projects) ? ext.projects : []
      }
    };
  }

  function pruneOldChatImages(brain) {
    if (!brain || !brain.workspace || !Array.isArray(brain.workspace.chats)) return;
    for (const thread of brain.workspace.chats) {
      if (!Array.isArray(thread.messages)) continue;
      let keptImages = 0;
      for (let i = thread.messages.length - 1; i >= 0; i--) {
        const m = thread.messages[i];
        if (m && m.image && String(m.image).startsWith("data:image/")) {
          keptImages++;
          if (keptImages > 3) {
            delete m.image;
            m.imagePruned = true;
          }
        }
      }
      if (thread.messages.length > 100) {
        thread.messages = thread.messages.slice(-100);
      }
    }
  }

  async function encryptEnvelope(key, saltB64, brainObj) {
    pruneOldChatImages(brainObj);
    const enc = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = enc.encode(AAD_TEXT);
    const plain = enc.encode(JSON.stringify(brainObj));
    const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, plain);
    return {
      format: "cali-encrypted-vault",
      version: 1,
      kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt_b64: saltB64 },
      cipher: { algorithm: "AES-GCM", iv_b64: toB64(iv), aad: AAD_TEXT },
      updated_at: new Date().toISOString(),
      ciphertext_b64: toB64(new Uint8Array(cipherBuf))
    };
  }

  function buildSharedBridgePayload(brain) {
    const sharedNodes = (brain.memory_core.nodes || [])
      .filter((n) => n && n.scope === "shared")
      .map((n) => ({
        id: n.id, key: n.key, category: n.category, subcategory: n.subcategory || "",
        value: n.value, details: n.details || "", triggers: n.triggers || [],
        scope: "shared", updated_at: n.updated_at || ""
      }));
    return {
      format: "cali-shared-memory-bridge",
      version: "0.13.1",
      owner: (brain.profile && brain.profile.userName) || "",
      updated_at: new Date().toISOString(),
      nodes: sharedNodes,
      standing_rules: brain.memory_core.standing_rules || [],
      projects: (brain.extended_brains && brain.extended_brains.projects) || [],
      coo_brain: (brain.extended_brains && brain.extended_brains.coo_brain) || {},
      agent_brains: (brain.extended_brains && brain.extended_brains.agent_brains) || {}
    };
  }

  async function pushNativeSharedBridge(brain) {
    const { CaliNative } = getPlugins();
    if (!brain || !CaliNative || !CaliNative.syncSharedMemoryBridge) return { ok: false };
    try {
      return await CaliNative.syncSharedMemoryBridge({ payloadJson: JSON.stringify(buildSharedBridgePayload(brain)) });
    } catch { return { ok: false }; }
  }

  function broadcastSyncPing(updatedAt) {
    try {
      localStorage.setItem(SYNC_PING_KEY, JSON.stringify({ updatedAt, at: Date.now() }));
    } catch {}
  }

  function emitSyncListeners() {
    for (const fn of syncListeners) {
      try { fn(ramBrain); } catch {}
    }
  }

  window.CaliVault = {
    async hasStoredVault() {
      const env = await idbGet(RECORD_KEY);
      return Boolean(env && env.format === "cali-encrypted-vault" && env.ciphertext_b64);
    },
    isUnlocked() { return Boolean(ramKey && ramBrain); },
    getBrain() { return ramBrain; },
    getLastBackupInfo() { return Object.assign({}, lastBackupStatus); },

    onSync(fn) {
      if (typeof fn === "function") syncListeners.push(fn);
    },

    async syncFromDiskIfNewer() {
      if (!ramKey || !ramBrain) return false;
      try {
        const env = await idbGet(RECORD_KEY);
        if (!env || !env.updated_at || env.updated_at === lastEnvelopeUpdatedAt) return false;
        if (lastEnvelopeUpdatedAt && env.updated_at < lastEnvelopeUpdatedAt) return false;
        const ivB64 = env.cipher && env.cipher.iv_b64;
        const aadStr = (env.cipher && env.cipher.aad) || AAD_TEXT;
        if (!ivB64 || !env.ciphertext_b64) return false;
        const decBuf = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: fromB64(ivB64), additionalData: new TextEncoder().encode(aadStr) },
          ramKey,
          fromB64(env.ciphertext_b64)
        );
        const parsed = JSON.parse(new TextDecoder().decode(decBuf));
        ramBrain = normalizeBrain(parsed);
        lastEnvelopeUpdatedAt = env.updated_at;
        emitSyncListeners();
        return true;
      } catch {
        return false;
      }
    },

    getActiveChat() {
      if (!ramBrain) return null;
      const chats = ramBrain.workspace.chats || [];
      let hit = chats.find((c) => c.id === ramBrain.workspace.activeChatId);
      if (!hit) {
        hit = chats[0] || createThread("General Chat");
        if (!chats.length) ramBrain.workspace.chats = [hit];
        ramBrain.workspace.activeChatId = hit.id;
      }
      return hit;
    },

    async createChatThread(title) {
      if (!ramBrain) return null;
      const t = createThread(title || "New Chat");
      ramBrain.workspace.chats.unshift(t);
      ramBrain.workspace.chats = ramBrain.workspace.chats.slice(0, 30);
      ramBrain.workspace.activeChatId = t.id;
      await this.seal();
      return t;
    },

    async selectChatThread(threadId) {
      if (!ramBrain) return null;
      const hit = (ramBrain.workspace.chats || []).find((c) => c.id === threadId);
      if (!hit) return null;
      ramBrain.workspace.activeChatId = hit.id;
      await this.seal({ skipDiskSync: true });
      return hit;
    },

    async deleteChatThread(threadId) {
      if (!ramBrain) return;
      ramBrain.workspace.chats = (ramBrain.workspace.chats || []).filter((c) => c.id !== threadId);
      if (!ramBrain.workspace.chats.length) {
        const fresh = createThread("General Chat");
        ramBrain.workspace.chats.push(fresh);
      }
      if (!ramBrain.workspace.chats.some((c) => c.id === ramBrain.workspace.activeChatId)) {
        ramBrain.workspace.activeChatId = ramBrain.workspace.chats[0].id;
      }
      await this.seal();
    },

    async appendChatMessage(msg, opts) {
      const o = opts || {};
      const thread = this.getActiveChat();
      if (!thread) return null;
      const entry = Object.assign({ id: uid("msg"), at: new Date().toISOString() }, msg);
      thread.messages.push(entry);
      thread.updatedAt = entry.at;
      if (entry.role === "user" && (thread.title === "New Chat" || thread.title === "General Chat") && entry.text) {
        thread.title = String(entry.text).replace(/\s+/g, " ").trim().slice(0, 42) || thread.title;
      }

      const idx = ramBrain.workspace.chats.findIndex((c) => c.id === thread.id);
      if (idx > 0) {
        ramBrain.workspace.chats.splice(idx, 1);
        ramBrain.workspace.chats.unshift(thread);
      }
      if (!o.skipSeal) await this.seal({ skipDiskSync: Boolean(o.skipDiskSync) });
      return entry;
    },

    async getBiometricStatus() {
      const { CaliBiometric } = getPlugins();
      if (!CaliBiometric || !CaliBiometric.isAvailable) return { available: false, enrolled: false };
      try { return await CaliBiometric.isAvailable(); } catch { return { available: false, enrolled: false }; }
    },
    async enableBiometricUnlock() {
      if (!ramPassphrase || !ramBrain) throw new Error("Unlock your vault with passphrase first.");
      const { CaliBiometric } = getPlugins();
      if (!CaliBiometric || !CaliBiometric.enrollSecret) throw new Error("Biometrics require the installed Cali app (Android or iPhone).");
      const res = await CaliBiometric.enrollSecret({ secret: ramPassphrase, title: "Enable Fingerprint / Face Unlock", subtitle: "Authenticate to bind Cali Vault to this device" });
      if (!res || !res.ok) throw new Error("Biometric enrollment canceled.");
      ramBrain.profile.prefs.biometricEnabled = true;
      await this.seal();
      return true;
    },
    async disableBiometricUnlock() {
      const { CaliBiometric } = getPlugins();
      if (CaliBiometric && CaliBiometric.clearSecret) { try { await CaliBiometric.clearSecret(); } catch {} }
      if (ramBrain) { ramBrain.profile.prefs.biometricEnabled = false; await this.seal(); }
      return true;
    },
    async unlockWithBiometric() {
      const { CaliBiometric } = getPlugins();
      if (!CaliBiometric || !CaliBiometric.retrieveSecret) throw new Error("Biometrics unavailable.");
      const res = await CaliBiometric.retrieveSecret({ title: "Unlock Cali Vault", subtitle: "Use Fingerprint or Face ID" });
      if (!res || !res.secret) throw new Error("Biometric authentication canceled.");
      return await this.unlock(res.secret, null);
    },

    async setPrivacyShieldMode(mode) {
      const valid = ["off", "sensitive", "always"].includes(mode) ? mode : "off";
      if (ramBrain) {
        ramBrain.profile.prefs.privacyShieldMode = valid;
        ramBrain.profile.prefs.privacyShield = (valid === "always");
        await this.seal();
      }
      await applyNativeFlagSecure(valid === "always");
      return valid;
    },
    async setPrivacyShield(enabled) {
      return await this.setPrivacyShieldMode(enabled ? "always" : "off");
    },
    async applyScreenSecurity(isSensitiveScreen) {
      const mode = (ramBrain && ramBrain.profile && ramBrain.profile.prefs && ramBrain.profile.prefs.privacyShieldMode) || "off";
      const shouldLock = mode === "always" || (mode === "sensitive" && Boolean(isSensitiveScreen));
      await applyNativeFlagSecure(shouldLock);
    },

    async initialize(passphrase, seed) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = toB64(salt);
      const key = await deriveAesKey(passphrase, salt);
      const brain = createDefaultBrain(seed);
      const env = await encryptEnvelope(key, saltB64, brain);
      await idbPut(RECORD_KEY, env);
      ramKey = key; ramSaltB64 = saltB64; ramBrain = brain; ramPassphrase = passphrase;
      const _cn1 = getPlugins().CaliNative; if (_cn1 && _cn1.setVolatileSession) _cn1.setVolatileSession({ secret: passphrase }).catch(() => {});
      lastEnvelopeUpdatedAt = env.updated_at;
      broadcastSyncPing(env.updated_at);
      await applyNativeFlagSecure(brain.profile.prefs.privacyShieldMode === "always");
      if (brain.profile.prefs.autoBackup !== false) await scheduleDebouncedDiskSync(env, true);
      await pushNativeSharedBridge(brain);
      return ramBrain;
    },

    async unlock(passphrase, importedEnv) {
      const env = importedEnv || (await idbGet(RECORD_KEY));
      if (!env || env.format !== "cali-encrypted-vault") throw new Error("No valid cali-vault.enc.json found.");
      const saltB64 = env.kdf && env.kdf.salt_b64 ? env.kdf.salt_b64 : "";
      const ivB64 = env.cipher && env.cipher.iv_b64 ? env.cipher.iv_b64 : "";
      const aadStr = env.cipher && env.cipher.aad ? env.cipher.aad : AAD_TEXT;
      const iters = (env.kdf && env.kdf.iterations) || ITERATIONS;
      if (!saltB64 || !ivB64 || !env.ciphertext_b64) throw new Error("Corrupted vault envelope.");
      const key = await deriveAesKey(passphrase, fromB64(saltB64), iters);
      const decBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromB64(ivB64), additionalData: new TextEncoder().encode(aadStr) },
        key,
        fromB64(env.ciphertext_b64)
      ).catch(() => { throw new Error("Incorrect passphrase or tampered vault file."); });
      const parsed = JSON.parse(new TextDecoder().decode(decBuf));
      const normalized = normalizeBrain(parsed);
      ramKey = key; ramSaltB64 = saltB64; ramBrain = normalized; ramPassphrase = passphrase;
      const _cn2 = getPlugins().CaliNative; if (_cn2 && _cn2.setVolatileSession) _cn2.setVolatileSession({ secret: passphrase }).catch(() => {});
      await applyNativeFlagSecure(ramBrain.profile.prefs.privacyShieldMode === "always");
      const reSealed = await encryptEnvelope(ramKey, ramSaltB64, ramBrain);
      await idbPut(RECORD_KEY, reSealed);
      lastEnvelopeUpdatedAt = reSealed.updated_at;
      broadcastSyncPing(reSealed.updated_at);
      if (ramBrain.profile.prefs.autoBackup !== false) scheduleDebouncedDiskSync(reSealed, false);
      pushNativeSharedBridge(ramBrain).catch(() => {});
      return ramBrain;
    },

    async seal(opts) {
      if (!ramKey || !ramSaltB64 || !ramBrain) return null;
      const env = await encryptEnvelope(ramKey, ramSaltB64, ramBrain);
      await idbPut(RECORD_KEY, env);
      lastEnvelopeUpdatedAt = env.updated_at;
      broadcastSyncPing(env.updated_at);
      const shouldSync = !(opts && opts.skipDiskSync) && ramBrain.profile.prefs.autoBackup !== false;
      if (shouldSync) scheduleDebouncedDiskSync(env, Boolean(opts && opts.immediateDiskSync));
      pushNativeSharedBridge(ramBrain).catch(() => {});
      return env;
    },

    async rotatePassphrase(newPassphrase) {
      if (!ramBrain) throw new Error("Unlock vault before rotating passphrase.");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = toB64(salt);
      const key = await deriveAesKey(newPassphrase, salt);
      const env = await encryptEnvelope(key, saltB64, ramBrain);
      await idbPut(RECORD_KEY, env);
      ramKey = key; ramSaltB64 = saltB64; ramPassphrase = newPassphrase;
      lastEnvelopeUpdatedAt = env.updated_at;
      broadcastSyncPing(env.updated_at);
      if (ramBrain.profile.prefs.biometricEnabled) { try { await this.enableBiometricUnlock(); } catch {} }
      if (ramBrain.profile.prefs.autoBackup !== false) await scheduleDebouncedDiskSync(env, true);
      return env;
    },

    async exportEnvelope() {
      if (ramKey && ramBrain) return await this.seal({ immediateDiskSync: true });
      return await idbGet(RECORD_KEY);
    },

    async exportToDeviceAndShare() {
      const env = await this.exportEnvelope();
      if (!env) throw new Error("No vault available to export.");
      const jsonText = JSON.stringify(env, null, 2) + "\n";
      const { Filesystem, Share } = getPlugins();
      if (Filesystem && Filesystem.writeFile) {
        const status = await syncBackupToAndroidStorage(env);
        let shareUrl = status.uri;
        if (!shareUrl) {
          const tmp = await Filesystem.writeFile({ path: "cali-vault.enc.json", data: jsonText, directory: "CACHE", encoding: "utf8" });
          shareUrl = tmp && tmp.uri ? tmp.uri : null;
        }
        if (Share && Share.share && shareUrl) {
          try { await Share.share({ title: "Cali Encrypted Vault", text: "cali-vault.enc.json (AES-256-GCM)", url: shareUrl, dialogTitle: "Save or Share Vault Backup" }); } catch {}
        }
        return { ok: true, path: status.path, shared: Boolean(Share && Share.share && shareUrl) };
      }
      const blob = new Blob([jsonText], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "cali-vault.enc.json"; a.click();
      return { ok: true, path: "Downloads/cali-vault.enc.json", shared: false };
    },

    async syncSharedMemoryBridge() {
      if (!ramBrain) return { ok: false };
      return await pushNativeSharedBridge(ramBrain);
    },

    async exportSharedBrainAndShare(passphraseOverride, includeApiKeys) {
      if (!ramBrain) throw new Error("Unlock your vault first.");
      const pass = String(passphraseOverride || "").trim();
      if (pass.length < 4) throw new Error("Enter a passphrase (4+ chars) to encrypt cali-shared-brain.enc.json.");
      const sharedObj = buildSharedBridgePayload(ramBrain);
      if (includeApiKeys === true) {
        sharedObj.keys = { K0: ramBrain.keys.K0 || "", pool: ramBrain.keys.pool || [], emergencyProvider: ramBrain.keys.emergencyProvider || null };
      }
      const enc = new TextEncoder();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveAesKey(pass, salt, ITERATIONS);
      const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode("cali-shared-brain-v1") }, key, enc.encode(JSON.stringify(sharedObj)));
      const outEnvelope = {
        format: "cali-shared-brain-vault",
        version: 1,
        kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt_b64: toB64(salt) },
        cipher: { algorithm: "AES-GCM", iv_b64: toB64(iv), aad: "cali-shared-brain-v1" },
        updated_at: new Date().toISOString(),
        shared_node_count: sharedObj.nodes.length,
        includes_api_keys: Boolean(includeApiKeys),
        ciphertext_b64: toB64(new Uint8Array(buf))
      };
      const jsonText = JSON.stringify(outEnvelope, null, 2) + "\n";
      const { Filesystem, Share } = getPlugins();
      if (Filesystem && Filesystem.writeFile) {
        const res = await Filesystem.writeFile({ path: "Cali/cali-shared-brain.enc.json", data: jsonText, directory: "DOCUMENTS", encoding: "utf8", recursive: true });
        if (Share && Share.share && res && res.uri) {
          try { await Share.share({ title: "Cali Shared Brain Vault", text: "cali-shared-brain.enc.json (Scoped Agency Sync)", url: res.uri, dialogTitle: "Share Scoped Cali Brain" }); } catch {}
        }
        return { ok: true, path: "Documents/Cali/cali-shared-brain.enc.json", sharedNodes: sharedObj.nodes.length };
      }
      const blob = new Blob([jsonText], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "cali-shared-brain.enc.json"; a.click();
      return { ok: true, path: "Downloads/cali-shared-brain.enc.json", sharedNodes: sharedObj.nodes.length };
    },

    async peekVaultDiff(passphrase, candidateEnv) {
      if (!candidateEnv || !candidateEnv.ciphertext_b64) throw new Error("Invalid encrypted vault JSON.");
      const enc = new TextEncoder();
      const saltB64 = candidateEnv.kdf && candidateEnv.kdf.salt_b64;
      const ivB64 = candidateEnv.cipher && candidateEnv.cipher.iv_b64;
      const aad = (candidateEnv.cipher && candidateEnv.cipher.aad) || AAD_TEXT;
      const iters = (candidateEnv.kdf && candidateEnv.kdf.iterations) || ITERATIONS;
      const key = await deriveAesKey(passphrase, fromB64(saltB64), iters);
      const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(ivB64), additionalData: enc.encode(aad) }, key, fromB64(candidateEnv.ciphertext_b64))
        .catch(() => { throw new Error("Passphrase did not unlock backup file."); });
      const incoming = JSON.parse(new TextDecoder().decode(dec));
      const cur = ramBrain || createDefaultBrain();
      const curMem = (cur.memory_core.nodes || []).length, incMem = ((incoming.memory_core && incoming.memory_core.nodes) || []).length;
      const curArt = (cur.workspace.artifacts || []).length, incArt = ((incoming.workspace && incoming.workspace.artifacts) || []).length;
      const curTasks = (cur.workspace.tasks || []).length, incTasks = ((incoming.workspace && incoming.workspace.tasks) || []).length;
      const curChats = (cur.workspace.chats || []).length, incChats = ((incoming.workspace && incoming.workspace.chats) || []).length;
      return {
        updatedAt: candidateEnv.updated_at || "Unknown",
        summaryLines: [
          "Memory Nodes: " + curMem + " -> " + incMem,
          "Artifacts: " + curArt + " -> " + incArt,
          "Flow & Notes: " + curTasks + " -> " + incTasks,
          "Encrypted Chat Threads: " + curChats + " -> " + incChats
        ],
        incoming
      };
    },

    lock() {
      const keepBridge = Boolean(ramBrain && ramBrain.profile && ramBrain.profile.prefs && ramBrain.profile.prefs.keepBridgeWhileLocked);
      ramKey = null; ramSaltB64 = null; ramBrain = null; ramPassphrase = null;
      const _cn3 = getPlugins().CaliNative; if (_cn3 && _cn3.clearVolatileSession) _cn3.clearVolatileSession().catch(() => {});
      if (!keepBridge) {
        const { CaliNative } = getPlugins();
        if (CaliNative && CaliNative.clearSharedMemoryBridge) {
          CaliNative.clearSharedMemoryBridge().catch(() => {});
        }
      }
    }
  };

  window.addEventListener("storage", (ev) => {
    if (ev.key === SYNC_PING_KEY) {
      window.CaliVault.syncFromDiskIfNewer().catch(() => {});
    }
  });
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  const LEGACY_PAL_MAP = {
    stenn: { mode: "dark", pal: "stenn" },
    indigo: { mode: "dark", pal: "stenn" },
    twilight: { mode: "dark", pal: "stenn" },
    alabaster: { mode: "light", pal: "stenn" },
    daylight: { mode: "light", pal: "stenn" },
    cobalt: { mode: "dark", pal: "cobalt" },
    cyan: { mode: "dark", pal: "cobalt" },
    arctic: { mode: "dark", pal: "cobalt" },
    emerald: { mode: "dark", pal: "emerald" },
    velvet: { mode: "dark", pal: "velvet" },
    amber: { mode: "dark", pal: "amber" },
    gold: { mode: "dark", pal: "amber" },
    champagne: { mode: "dark", pal: "champagne" },
    mercury: { mode: "dark", pal: "slate" },
    paper: { mode: "light", pal: "slate" },
    slate: { mode: "dark", pal: "slate" },
    teal: { mode: "dark", pal: "teal" }
  };

  function upgradeV140Schema(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.profile = brain.profile || {};
    brain.profile.prefs = brain.profile.prefs || {};
    const pr = brain.profile.prefs;

    if (pr.colorMode !== "dark" && pr.colorMode !== "light") {
      const mapped = LEGACY_PAL_MAP[pr.paletteId] || { mode: "dark", pal: "stenn" };
      pr.colorMode = mapped.mode;
      pr.paletteId = mapped.pal;
    } else {
      const mapped = LEGACY_PAL_MAP[pr.paletteId];
      pr.paletteId = mapped ? mapped.pal : "stenn";
    }
    if (typeof pr.showContextPill !== "boolean") pr.showContextPill = true;

    brain.keys = brain.keys || {};
    if (!brain.keys.gistSync || typeof brain.keys.gistSync !== "object") {
      brain.keys.gistSync = { token: "", gistId: "", lastSyncAt: null };
    }

    brain.workspace = brain.workspace || {};
    if (Array.isArray(brain.workspace.skills)) {
      for (const sk of brain.workspace.skills) {
        if (sk && typeof sk.pinned !== "boolean") sk.pinned = false;
      }
    }

    brain.memory_core = brain.memory_core || { nodes: [], edges: [], standing_rules: [] };
    if (!Array.isArray(brain.memory_core.standing_rules)) brain.memory_core.standing_rules = [];
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);

  V.initialize = async function (pass, seed) { return upgradeV140Schema(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return upgradeV140Schema(await prevUnlock(pass, env)); };
  V.seal = async function (opts) {
    const b = V.getBrain();
    if (b) upgradeV140Schema(b);
    return await prevSeal(opts);
  };

  V.pushEncryptedGist = async function () {
    const b = V.getBrain();
    if (!b) throw new Error("Unlock Cali first.");
    const gs = b.keys && b.keys.gistSync;
    const tok = gs && String(gs.token || "").trim();
    if (!tok) throw new Error("Add your Cloud Sync Token first.");
    const env = await V.exportEnvelope();
    const body = {
      description: "Encrypted Vault Backup",
      public: false,
      files: { "cali-vault.enc.json": { content: JSON.stringify(env, null, 2) } }
    };
    const isUpdate = Boolean(gs.gistId && String(gs.gistId).trim());
    const url = isUpdate ? ("https://api.github.com/gists/" + encodeURIComponent(gs.gistId.trim())) : "https://api.github.com/gists";
    const res = await fetch(url, {
      method: isUpdate ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/vnd.github+json", "Authorization": "Bearer " + tok },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error("Cloud sync error " + res.status);
    const data = await res.json();
    gs.gistId = data.id || gs.gistId;
    gs.lastSyncAt = new Date().toISOString();
    await V.seal({ skipDiskSync: true });
    return { ok: true, gistId: gs.gistId, at: gs.lastSyncAt };
  };

  V.pullEncryptedGist = async function (passphrase) {
    const b = V.getBrain();
    const gs = b && b.keys && b.keys.gistSync;
    const tok = gs && String(gs.token || "").trim();
    const gid = gs && String(gs.gistId || "").trim();
    if (!tok || !gid) throw new Error("Enter both your Cloud Sync Token and Sync Slot ID first.");
    const res = await fetch("https://api.github.com/gists/" + encodeURIComponent(gid), {
      headers: { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + tok }
    });
    if (!res.ok) throw new Error("Cloud sync error " + res.status);
    const data = await res.json();
    const fileObj = data && data.files && data.files["cali-vault.enc.json"];
    if (!fileObj || !fileObj.content) throw new Error("No cali-vault.enc.json found in that Gist.");
    const env = JSON.parse(fileObj.content);
    await V.unlock(passphrase, env);
    return { ok: true, updatedAt: env.updated_at || "" };
  };
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  function ensureV150Schema(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.profile = brain.profile || {};
    brain.profile.prefs = brain.profile.prefs || {};
    const pr = brain.profile.prefs;
    if (typeof pr.heartbeatEnabled !== "boolean") pr.heartbeatEnabled = true;
    if (typeof pr.heartbeatStartHr !== "number") pr.heartbeatStartHr = 7;
    if (typeof pr.heartbeatEndHr !== "number") pr.heartbeatEndHr = 22;
    if (!["ferrofluid", "chladni", "horizon", "calicore"].includes(pr.visualStyle)) pr.visualStyle = "ferrofluid";

    brain.self_model = brain.self_model || {};
    if (!Array.isArray(brain.self_model.declined_patterns)) brain.self_model.declined_patterns = [];
    if (typeof brain.self_model.owner_summary !== "string") brain.self_model.owner_summary = "";
    if (!brain.self_model.last_heartbeat_at) brain.self_model.last_heartbeat_at = null;

    brain.memory_core = brain.memory_core || { nodes: [], edges: [], standing_rules: [] };
    if (!Array.isArray(brain.memory_core.experiences)) brain.memory_core.experiences = [];
    if (!Array.isArray(brain.memory_core.archived_nodes)) brain.memory_core.archived_nodes = [];
    for (const n of (brain.memory_core.nodes || [])) {
      if (n && !n.valid_from) n.valid_from = n.created_at || n.updated_at || new Date().toISOString();
    }

    brain.workspace = brain.workspace || {};
    if (!Array.isArray(brain.workspace.scheduled_tasks)) brain.workspace.scheduled_tasks = [];
    if (typeof brain.workspace.proactive_card === "undefined") brain.workspace.proactive_card = null;
    for (const c of (brain.workspace.chats || [])) {
      if (c && typeof c.compressed_summary !== "string") c.compressed_summary = "";
    }
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);

  V.initialize = async function (pass, seed) { return ensureV150Schema(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return ensureV150Schema(await prevUnlock(pass, env)); };
  V.seal = async function (opts) {
    const b = V.getBrain();
    if (b) ensureV150Schema(b);
    return await prevSeal(opts);
  };
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  const DEFAULT_CODING_DNA = [
    "Typography: Use clean Poppins / system-sans hierarchy with generous spacing and zero clutter.",
    "Icons: ZERO emojis anywhere in UI, headers, or code — always use uniform minimalist inline geometric SVGs (1.65px stroke, 24x24 viewBox).",
    "Theme Discipline: Strictly separate Dark and Light color tokens; never hardcode dark slabs in light mode and avoid generic purple-blue AI-slop gradients.",
    "Mobile-First Craft: Design for 360px-430px vertical mobile screens first (stacked cards, sticky headers/bars, >=44px tap targets, zero horizontal overflow, zero squished desktop sidebars), scaling cleanly to desktop.",
    "Real Interactivity: Always ship complete, working JavaScript interactivity with realistic sample data — never static placeholder dots, empty boxes, or TODO stubs.",
    "UX Safety & Security: Clear confirmation modals for destructive actions (zero alert/confirm), escape untrusted text (no raw XSS/eval sinks), zero broken external CDNs, and plain everyday consumer labels."
  ];

  function ensureV152(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.self_model = brain.self_model || {};
    if (!Array.isArray(brain.self_model.coding_dna) || !brain.self_model.coding_dna.length) {
      brain.self_model.coding_dna = DEFAULT_CODING_DNA.slice();
    }
    brain.workspace = brain.workspace || {};
    if (Array.isArray(brain.workspace.skills)) {
      for (const sk of brain.workspace.skills) {
        if (!sk) continue;
        if (!Array.isArray(sk.learned_addenda)) sk.learned_addenda = [];
        if (typeof sk.distilled !== "string") sk.distilled = "";
      }
    }
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);
  V.initialize = async function (pass, seed) { return ensureV152(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return ensureV152(await prevUnlock(pass, env)); };
  V.seal = async function (opts) { const b = V.getBrain(); if (b) ensureV152(b); return await prevSeal(opts); };
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  function ensureLinkSchema(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.workspace = brain.workspace || {};
    if (!brain.workspace.cali_link || typeof brain.workspace.cali_link !== "object") {
      brain.workspace.cali_link = {};
    }
    const c = brain.workspace.cali_link;
    const defs = {
      enabled: false,
      supabaseUrl: "",
      supabaseKey: "",
      linkSecretB64: "",
      channelId: "",
      myId: "",
      myName: (brain.profile && brain.profile.userName) || "",
      partnerName: "",
      disconnectThresholdMin: 30,
      paused: false,
      sharePresence: true,
      shareExactAddress: false,
      sosActive: false,
      sosSentAt: null,
      homeGeofence: "",
      workGeofence: "",
      lastPresenceSentAt: null,
      partnerPresence: null,
      messages: [],
      sharedItems: [],
      notifiedIds: [],
      keepAliveEnabled: true,
      activeTrip: null,
      partnerTrip: null
    };
    for (const k of Object.keys(defs)) {
      if (typeof c[k] === "undefined") c[k] = defs[k];
    }
    if (!Array.isArray(c.messages)) c.messages = [];
    if (!Array.isArray(c.sharedItems)) c.sharedItems = [];
    if (!Array.isArray(c.notifiedIds)) c.notifiedIds = [];
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);
  V.initialize = async function (pass, seed) { return ensureLinkSchema(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return ensureLinkSchema(await prevUnlock(pass, env)); };
  V.seal = async function (opts) { const b = V.getBrain(); if (b) ensureLinkSchema(b); return await prevSeal(opts); };
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  function ensureV1611Schema(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.workspace = brain.workspace || {};
    if (!Array.isArray(brain.workspace.automations)) brain.workspace.automations = [];
    if (!brain.workspace.health_telemetry || typeof brain.workspace.health_telemetry !== "object") {
      brain.workspace.health_telemetry = {};
    }
    const ht = brain.workspace.health_telemetry;
    if (!ht.latest || typeof ht.latest !== "object") ht.latest = null;
    if (!Array.isArray(ht.history)) ht.history = [];
    if (typeof ht.shareInSos !== "boolean") ht.shareInSos = true;
    if (typeof ht.showHomeVitals !== "boolean") ht.showHomeVitals = true;
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);
  V.initialize = async function (pass, seed) { return ensureV1611Schema(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return ensureV1611Schema(await prevUnlock(pass, env)); };
  V.seal = async function (opts) { const b = V.getBrain(); if (b) ensureV1611Schema(b); return await prevSeal(opts); };
})();

(function () {
  "use strict";
  const V = window.CaliVault;
  if (!V) return;

  function ensureV170Schema(brain) {
    if (!brain || typeof brain !== "object") return brain;
    brain.profile = brain.profile || {};
    if (!Array.isArray(brain.profile.dictionary)) brain.profile.dictionary = [];
    if (!brain.profile.voiceprints || typeof brain.profile.voiceprints !== "object") {
      brain.profile.voiceprints = {};
    }
    const vp = brain.profile.voiceprints;
    if (typeof vp.enabled !== "boolean") vp.enabled = false;
    if (typeof vp.ownerThreshold !== "number") vp.ownerThreshold = 0.80;
    if (typeof vp.partnerThreshold !== "number") vp.partnerThreshold = 0.78;
    if (typeof vp.owner === "undefined") vp.owner = null;
    if (typeof vp.partner === "undefined") vp.partner = null;
    return brain;
  }

  const prevInit = V.initialize.bind(V);
  const prevUnlock = V.unlock.bind(V);
  const prevSeal = V.seal.bind(V);
  V.initialize = async function (pass, seed) { return ensureV170Schema(await prevInit(pass, seed)); };
  V.unlock = async function (pass, env) { return ensureV170Schema(await prevUnlock(pass, env)); };
  V.seal = async function (opts) { const b = V.getBrain(); if (b) ensureV170Schema(b); return await prevSeal(opts); };
})();
