(function () {
  "use strict";
  const DB_NAME = "cali_vault_store";
  const STORE_NAME = "vaults";
  const RECORD_KEY = "primary";
  const BACKUP_PATH = "Cali/cali-vault.enc.json";
  const ITERATIONS = 600000;
  const AAD_TEXT = "cali-vault-v1";

  let ramKey = null;
  let ramSaltB64 = null;
  let ramBrain = null;
  let ramPassphrase = null;
  let lastBackupStatus = { ok: false, path: "Documents/Cali/cali-vault.enc.json", at: null, error: null };

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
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

  async function deriveAesKey(passphrase, saltBytes) {
    const enc = new TextEncoder();
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: ITERATIONS, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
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
        const fallback = await Filesystem.writeFile({
          path: BACKUP_PATH,
          data: jsonText,
          directory: "DATA",
          encoding: "utf8",
          recursive: true
        });
        lastBackupStatus = { ok: true, path: "AppData/Cali/cali-vault.enc.json", uri: fallback && fallback.uri ? fallback.uri : null, at: new Date().toISOString(), error: null };
        return lastBackupStatus;
      } catch (err2) {
        lastBackupStatus = { ok: false, path: "Documents/Cali/cali-vault.enc.json", uri: null, at: new Date().toISOString(), error: err2 && err2.message ? err2.message : String(err) };
        return lastBackupStatus;
      }
    }
  }

  function createDefaultBrain(seed) {
    const s = seed && typeof seed === "object" ? seed : {};
    return {
      keys: { K0: s.apiKey || "", pool: [], github_pat: "" },
      profile: {
        userName: s.userName || "",
        languagePref: "en",
        onboardingComplete: Boolean(s.userName),
        location: { lat: 14.6760, lon: 121.0437, label: "Quezon City", exact_address: "", accuracy_m: null, source: "default", updated_at: null },
        models: {
          chatPrimary: "",
          chatSecondary: "",
          voicePrimary: "",
          voiceSecondary: "",
          availableChat: [],
          availableVoice: [],
          lastSyncedAt: null
        },
        prefs: {
          theme: "nocturne",
          accent: "marigold",
          quietHours: false,
          autoLockSec: 0,
          haptics: true,
          wakeLock: false,
          autoBackup: true,
          biometricEnabled: false,
          privacyShield: false,
          floatingOrbEnabled: false,
          cinemaStealthAuto: true,
          sightDefaultMode: "guide"
        }
      },
      self_model: {
        style_notes: "Warm, concise, observant, grounded, zero fluff.",
        active_focus: [],
        lessons_learned: [],
        last_reflection: "",
        total_learned_count: 0,
        updated_at: null
      },
      memory_core: { nodes: [], edges: [], standing_rules: [] },
      workspace: { tasks: [], pending_decisions: [], journal_entries: [], artifacts: [], research_jobs: [] },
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
    const chatPrimary = typeof mod.chatPrimary === "string" && mod.chatPrimary.trim() ? mod.chatPrimary.trim() : (typeof mod.chat === "string" ? mod.chat.trim() : "");
    const chatSecondary = typeof mod.chatSecondary === "string" ? mod.chatSecondary.trim() : "";
    const voicePrimary = typeof mod.voicePrimary === "string" && mod.voicePrimary.trim() ? mod.voicePrimary.trim() : (typeof mod.liveVoice === "string" ? mod.liveVoice.trim() : "");
    const voiceSecondary = typeof mod.voiceSecondary === "string" ? mod.voiceSecondary.trim() : "";
    return {
      keys: {
        K0: typeof k.K0 === "string" ? k.K0 : def.keys.K0,
        pool: Array.isArray(k.pool) ? k.pool.map(String).filter(Boolean) : [],
        github_pat: typeof k.github_pat === "string" ? k.github_pat : ""
      },
      profile: {
        userName: typeof p.userName === "string" ? p.userName : def.profile.userName,
        languagePref: typeof p.languagePref === "string" ? p.languagePref : def.profile.languagePref,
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
          chatPrimary,
          chatSecondary,
          voicePrimary,
          voiceSecondary,
          availableChat: Array.isArray(mod.availableChat) ? mod.availableChat : [],
          availableVoice: Array.isArray(mod.availableVoice) ? mod.availableVoice : [],
          lastSyncedAt: typeof mod.lastSyncedAt === "string" ? mod.lastSyncedAt : null
        },
        prefs: {
          theme: typeof pref.theme === "string" ? pref.theme : def.profile.prefs.theme,
          accent: typeof pref.accent === "string" ? pref.accent : def.profile.prefs.accent,
          quietHours: Boolean(pref.quietHours),
          autoLockSec: Number.isFinite(Number(pref.autoLockSec)) ? Number(pref.autoLockSec) : 0,
          haptics: pref.haptics !== false,
          wakeLock: Boolean(pref.wakeLock),
          autoBackup: pref.autoBackup !== false,
          biometricEnabled: Boolean(pref.biometricEnabled),
          privacyShield: Boolean(pref.privacyShield),
          floatingOrbEnabled: Boolean(pref.floatingOrbEnabled),
          cinemaStealthAuto: pref.cinemaStealthAuto !== false,
          sightDefaultMode: pref.sightDefaultMode === "confirm" ? "confirm" : "guide"
        }
      },
      self_model: {
        style_notes: typeof sm.style_notes === "string" && sm.style_notes.trim() ? sm.style_notes : def.self_model.style_notes,
        active_focus: Array.isArray(sm.active_focus) ? sm.active_focus.map(String).slice(0, 8) : [],
        lessons_learned: Array.isArray(sm.lessons_learned) ? sm.lessons_learned.slice(0, 24) : [],
        last_reflection: typeof sm.last_reflection === "string" ? sm.last_reflection : "",
        total_learned_count: Number.isFinite(Number(sm.total_learned_count)) ? Number(sm.total_learned_count) : 0,
        updated_at: typeof sm.updated_at === "string" ? sm.updated_at : null
      },
      memory_core: {
        nodes: Array.isArray(mc.nodes) ? mc.nodes : [],
        edges: Array.isArray(mc.edges) ? mc.edges : [],
        standing_rules: Array.isArray(mc.standing_rules) ? mc.standing_rules : []
      },
      workspace: {
        tasks: Array.isArray(ws.tasks) ? ws.tasks : [],
        pending_decisions: Array.isArray(ws.pending_decisions) ? ws.pending_decisions : [],
        journal_entries: Array.isArray(ws.journal_entries) ? ws.journal_entries : [],
        artifacts: Array.isArray(ws.artifacts) ? ws.artifacts : [],
        research_jobs: Array.isArray(ws.research_jobs) ? ws.research_jobs : []
      },
      extended_brains: {
        coo_brain: ext.coo_brain && typeof ext.coo_brain === "object" ? ext.coo_brain : {},
        agent_brains: ext.agent_brains && typeof ext.agent_brains === "object" ? ext.agent_brains : {},
        projects: Array.isArray(ext.projects) ? ext.projects : []
      }
    };
  }

  async function encryptEnvelope(key, saltB64, brainObj) {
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

  async function applyPrivacyShieldPref(enabled) {
    const { CaliNative } = getPlugins();
    if (CaliNative && CaliNative.setPrivacyShield) {
      try { await CaliNative.setPrivacyShield({ enabled: Boolean(enabled) }); } catch {}
    }
  }

  window.CaliVault = {
    async hasStoredVault() {
      const env = await idbGet(RECORD_KEY);
      return Boolean(env && env.format === "cali-encrypted-vault" && env.ciphertext_b64);
    },
    isUnlocked() { return Boolean(ramKey && ramBrain); },
    getBrain() { return ramBrain; },
    getLastBackupInfo() { return { ...lastBackupStatus }; },
    async getBiometricStatus() {
      const { CaliBiometric } = getPlugins();
      if (!CaliBiometric || !CaliBiometric.isAvailable) return { available: false, enrolled: false };
      try { return await CaliBiometric.isAvailable(); } catch { return { available: false, enrolled: false }; }
    },
    async enableBiometricUnlock() {
      if (!ramPassphrase || !ramBrain) throw new Error("Unlock your vault with passphrase first.");
      const { CaliBiometric } = getPlugins();
      if (!CaliBiometric || !CaliBiometric.enrollSecret) throw new Error("Biometrics require installed Android APK.");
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
    async setPrivacyShield(enabled) {
      if (ramBrain) { ramBrain.profile.prefs.privacyShield = Boolean(enabled); await this.seal(); }
      await applyPrivacyShieldPref(enabled);
    },
    async initialize(passphrase, seed) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = toB64(salt);
      const key = await deriveAesKey(passphrase, salt);
      const brain = createDefaultBrain(seed);
      const env = await encryptEnvelope(key, saltB64, brain);
      await idbPut(RECORD_KEY, env);
      ramKey = key; ramSaltB64 = saltB64; ramBrain = brain; ramPassphrase = passphrase;
      await applyPrivacyShieldPref(brain.profile.prefs.privacyShield);
      if (brain.profile.prefs.autoBackup !== false) await syncBackupToAndroidStorage(env);
      return ramBrain;
    },
    async unlock(passphrase, importedEnv) {
      const env = importedEnv || (await idbGet(RECORD_KEY));
      if (!env || env.format !== "cali-encrypted-vault") throw new Error("No valid cali-vault.enc.json found.");
      const saltB64 = env.kdf && env.kdf.salt_b64 ? env.kdf.salt_b64 : "";
      const ivB64 = env.cipher && env.cipher.iv_b64 ? env.cipher.iv_b64 : "";
      const aadStr = env.cipher && env.cipher.aad ? env.cipher.aad : AAD_TEXT;
      if (!saltB64 || !ivB64 || !env.ciphertext_b64) throw new Error("Corrupted vault envelope.");
      const key = await deriveAesKey(passphrase, fromB64(saltB64));
      const decBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromB64(ivB64), additionalData: new TextEncoder().encode(aadStr) },
        key,
        fromB64(env.ciphertext_b64)
      ).catch(() => { throw new Error("Incorrect passphrase or tampered vault file."); });
      const parsed = JSON.parse(new TextDecoder().decode(decBuf));
      const normalized = normalizeBrain(parsed);
      ramKey = key; ramSaltB64 = saltB64; ramBrain = normalized; ramPassphrase = passphrase;
      await applyPrivacyShieldPref(ramBrain.profile.prefs.privacyShield);
      const reSealed = await encryptEnvelope(ramKey, ramSaltB64, ramBrain);
      await idbPut(RECORD_KEY, reSealed);
      if (ramBrain.profile.prefs.autoBackup !== false) await syncBackupToAndroidStorage(reSealed);
      return ramBrain;
    },
    async seal(opts) {
      if (!ramKey || !ramSaltB64 || !ramBrain) return null;
      const env = await encryptEnvelope(ramKey, ramSaltB64, ramBrain);
      await idbPut(RECORD_KEY, env);
      const shouldSync = !(opts && opts.skipDiskSync) && ramBrain.profile.prefs.autoBackup !== false;
      if (shouldSync) await syncBackupToAndroidStorage(env);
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
      if (ramBrain.profile.prefs.biometricEnabled) { try { await this.enableBiometricUnlock(); } catch {} }
      if (ramBrain.profile.prefs.autoBackup !== false) await syncBackupToAndroidStorage(env);
      return env;
    },
    async exportEnvelope() {
      if (ramKey && ramBrain) return await this.seal();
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
      return { ok: true, path: "Browser Downloads/cali-vault.enc.json", shared: false };
    },
    lock() { ramKey = null; ramSaltB64 = null; ramBrain = null; ramPassphrase = null; }
  };
})();
