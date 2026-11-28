(function () {
  'use strict';
  const DB_NAME = "cali_vault_db";
  const STORE_NAME = "cali_vault_store";
  const RECORD_KEY = "primary_vault";
  const AAD_TEXT = "cali-vault-v1";
  const ITERATIONS = 600000;

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function toB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function fromB64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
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

  async function idbGet() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(envelope) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(envelope, RECORD_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deriveAesKey(passphrase, saltBytes, iterations = ITERATIONS) {
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function createEmptyBrain() {
    return {
      keys: { K0: "", pool: [], github_pat: "" },
      profile: {
        userName: "",
        languagePref: "en",
        onboardingComplete: false,
        location: { lat: 14.676, lon: 121.0437, label: "Quezon City" },
        models: { chat: "gemini-3.1-flash", liveVoice: "gemini-3.8-live" },
        prefs: { autoLockSec: 0, haptics: true, wakeLock: false, quietHours: false }
      },
      memory_core: { nodes: [], edges: [], standing_rules: [] },
      workspace: { tasks: [], pending_decisions: [], journal_entries: [] },
      extended_brains: { coo_brain: {}, agent_brains: {}, projects: [] }
    };
  }

  function normalizeBrain(parsed) {
    const base = createEmptyBrain();
    const p = parsed && typeof parsed === "object" ? parsed : {};
    const pKeys = p.keys && typeof p.keys === "object" ? p.keys : {};
    const pProfile = p.profile && typeof p.profile === "object" ? p.profile : {};
    const pMem = p.memory_core && typeof p.memory_core === "object" ? p.memory_core : {};
    const pWork = p.workspace && typeof p.workspace === "object" ? p.workspace : {};
    const pExt = p.extended_brains && typeof p.extended_brains === "object" ? p.extended_brains : {};
    return {
      ...base,
      ...p,
      keys: {
        ...base.keys,
        ...pKeys,
        pool: Array.isArray(pKeys.pool) ? pKeys.pool : []
      },
      profile: {
        ...base.profile,
        ...pProfile,
        location: { ...base.profile.location, ...(pProfile.location && typeof pProfile.location === "object" ? pProfile.location : {}) },
        models: { ...base.profile.models, ...(pProfile.models && typeof pProfile.models === "object" ? pProfile.models : {}) },
        prefs: { ...base.profile.prefs, ...(pProfile.prefs && typeof pProfile.prefs === "object" ? pProfile.prefs : {}) }
      },
      memory_core: {
        ...base.memory_core,
        ...pMem,
        nodes: Array.isArray(pMem.nodes) ? pMem.nodes : [],
        edges: Array.isArray(pMem.edges) ? pMem.edges : [],
        standing_rules: Array.isArray(pMem.standing_rules) ? pMem.standing_rules : []
      },
      workspace: {
        ...base.workspace,
        ...pWork,
        tasks: Array.isArray(pWork.tasks) ? pWork.tasks : [],
        pending_decisions: Array.isArray(pWork.pending_decisions) ? pWork.pending_decisions : [],
        journal_entries: Array.isArray(pWork.journal_entries) ? pWork.journal_entries : []
      },
      extended_brains: {
        ...base.extended_brains,
        ...pExt
      }
    };
  }

  let ramKey = null;
  let ramSaltB64 = null;
  let ramBrain = null;
  let lastEnvelope = null;

  window.CaliVault = {
    isUnlocked: () => Boolean(ramKey && ramBrain),
    getBrain: () => ramBrain,
    getEnvelope: () => lastEnvelope,

    async hasStoredVault() {
      const env = await idbGet();
      lastEnvelope = env;
      return Boolean(env && env.format === "cali-encrypted-vault");
    },

    async initialize(passphrase, initialPatch) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      ramKey = await deriveAesKey(passphrase, salt, ITERATIONS);
      ramSaltB64 = toB64(salt);
      ramBrain = createEmptyBrain();
      if (initialPatch && typeof initialPatch === "object") {
        if (initialPatch.apiKey) ramBrain.keys.K0 = initialPatch.apiKey.trim();
        if (initialPatch.userName) {
          ramBrain.profile.userName = initialPatch.userName.trim();
          ramBrain.profile.onboardingComplete = true;
        }
      }
      await this.seal();
      return ramBrain;
    },

    async unlock(passphrase, externalEnvelope) {
      const env = externalEnvelope || (await idbGet());
      if (!env || env.format !== "cali-encrypted-vault") {
        throw new Error("No encrypted Cali vault found.");
      }
      const salt = fromB64(env.kdf.salt_b64);
      const iv = fromB64(env.cipher.iv_b64);
      const cipherBytes = fromB64(env.ciphertext_b64);
      const aad = enc.encode(env.cipher.aad || AAD_TEXT);
      const key = await deriveAesKey(passphrase, salt, env.kdf.iterations || ITERATIONS);
      let plainBuf;
      try {
        plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, key, cipherBytes);
      } catch {
        throw new Error("Invalid passphrase or corrupted vault file.");
      }
      const parsed = JSON.parse(dec.decode(plainBuf));
      ramKey = key;
      ramSaltB64 = env.kdf.salt_b64;
      ramBrain = normalizeBrain(parsed);
      lastEnvelope = env;
      if (externalEnvelope) await idbPut(env);
      return ramBrain;
    },

    async seal() {
      if (!ramKey || !ramBrain || !ramSaltB64) throw new Error("Vault is locked.");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const aad = enc.encode(AAD_TEXT);
      const plainBytes = enc.encode(JSON.stringify(ramBrain));
      const encBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, ramKey, plainBytes);
      const envelope = {
        format: "cali-encrypted-vault",
        version: 1,
        kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt_b64: ramSaltB64 },
        cipher: { algorithm: "AES-GCM", iv_b64: toB64(iv), aad: AAD_TEXT },
        updated_at: new Date().toISOString(),
        ciphertext_b64: toB64(new Uint8Array(encBuf))
      };
      await idbPut(envelope);
      lastEnvelope = envelope;
      return envelope;
    },

    async rotatePassphrase(newPassphrase) {
      if (!ramBrain) throw new Error("Unlock vault first.");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      ramKey = await deriveAesKey(newPassphrase, salt, ITERATIONS);
      ramSaltB64 = toB64(salt);
      return await this.seal();
    },

    lock() {
      ramKey = null;
      ramBrain = null;
    }
  };
})();
