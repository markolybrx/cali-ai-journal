(function () {
  "use strict";

  const BANDS = 16;
  const DIM = 24;

  function l2Normalize(vec) {
    let sum = 0;
    for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
    const norm = Math.sqrt(sum) || 1;
    return vec.map((v) => Number((v / norm).toFixed(5)));
  }

  function cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    return (na && nb) ? (dot / (Math.sqrt(na) * Math.sqrt(nb))) : 0;
  }

  function computeRms(pcm) {
    if (!pcm || !pcm.length) return 0;
    let s = 0;
    for (let i = 0; i < pcm.length; i++) s += pcm[i] * pcm[i];
    return Math.sqrt(s / pcm.length);
  }

  function extractFrameFeatures(frame, sampleRate) {
    const n = frame.length;
    if (n < 64) return null;
    const sr = sampleRate || 16000;
    let rmsSum = 0, zcr = 0;
    const emph = new Float32Array(n);
    emph[0] = frame[0];
    for (let i = 1; i < n; i++) {
      emph[i] = frame[i] - 0.97 * frame[i - 1];
      rmsSum += frame[i] * frame[i];
      if ((frame[i] >= 0 && frame[i - 1] < 0) || (frame[i] < 0 && frame[i - 1] >= 0)) zcr++;
    }
    const rms = Math.sqrt(rmsSum / n);
    if (rms < 0.008) return null;

    const melMin = 2595 * Math.log10(1 + 120 / 700);
    const melMax = 2595 * Math.log10(1 + Math.min(7200, sr * 0.45) / 700);
    const freqs = [];
    for (let b = 0; b < BANDS; b++) {
      const m = melMin + ((melMax - melMin) * (b + 0.5)) / BANDS;
      freqs.push(700 * (Math.pow(10, m / 2595) - 1));
    }

    const energies = new Float32Array(BANDS);
    let weightedFreq = 0, totalPow = 0;
    for (let b = 0; b < BANDS; b++) {
      const omega = (2 * Math.PI * freqs[b]) / sr;
      const coeff = 2 * Math.cos(omega);
      let s0 = 0, s1 = 0, s2 = 0;
      for (let i = 0; i < n; i++) {
        const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
        s0 = emph[i] * w + coeff * s1 - s2;
        s2 = s1; s1 = s0;
      }
      const pwr = Math.max(1e-9, s1 * s1 + s2 * s2 - coeff * s1 * s2);
      energies[b] = Math.log(1 + pwr);
      weightedFreq += freqs[b] * energies[b];
      totalPow += energies[b];
    }

    const centroid = totalPow > 0 ? (weightedFreq / totalPow) / 4000 : 0.25;
    let cum = 0, rollIdx = BANDS - 1;
    for (let b = 0; b < BANDS; b++) {
      cum += energies[b];
      if (cum >= totalPow * 0.85) { rollIdx = b; break; }
    }
    const rolloff = rollIdx / BANDS;

    let bestLag = 40, bestCorr = -1;
    const minLag = Math.max(20, Math.floor(sr / 360));
    const maxLag = Math.min(n - 2, Math.floor(sr / 75));
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let c = 0;
      for (let i = 0; i < n - lag; i += 2) c += frame[i] * frame[i + lag];
      if (c > bestCorr) { bestCorr = c; bestLag = lag; }
    }
    const pitchNorm = Math.min(1, Math.max(0, (sr / bestLag - 75) / 285));

    const lowE = (energies[0] + energies[1] + energies[2] + energies[3]) * 0.25;
    const midE = (energies[5] + energies[6] + energies[7] + energies[8]) * 0.25;
    const hiE = (energies[11] + energies[12] + energies[13] + energies[14]) * 0.25;
    const tilt = (lowE - hiE) / Math.max(0.2, lowE + hiE);
    const midRatio = midE / Math.max(0.2, lowE + midE + hiE);

    const feat = new Array(DIM);
    for (let b = 0; b < BANDS; b++) feat[b] = energies[b];
    feat[16] = centroid * 2.4;
    feat[17] = rolloff * 2.0;
    feat[18] = (zcr / n) * 4.5;
    feat[19] = pitchNorm * 3.2;
    feat[20] = tilt * 2.2;
    feat[21] = midRatio * 2.4;
    feat[22] = Math.log(1 + rms * 50) * 0.4;
    feat[23] = (energies[2] - energies[10]) * 0.5;
    return feat;
  }

  function extractEmbedding(pcmFloat32, sampleRate) {
    if (!pcmFloat32 || pcmFloat32.length < 512) return null;
    const sr = sampleRate || 16000;
    const frameLen = 512, hop = 256;
    const acc = new Float64Array(DIM);
    let voiced = 0;
    for (let off = 0; off + frameLen <= pcmFloat32.length; off += hop) {
      const f = extractFrameFeatures(pcmFloat32.subarray(off, off + frameLen), sr);
      if (!f) continue;
      voiced++;
      for (let k = 0; k < DIM; k++) acc[k] += f[k];
    }
    if (voiced < 4) return null;
    const avg = new Array(DIM);
    for (let k = 0; k < DIM; k++) avg[k] = acc[k] / voiced;
    return l2Normalize(avg);
  }

  function mergeEmbeddings(vectors) {
    const valid = (vectors || []).filter((v) => Array.isArray(v) && v.length === DIM);
    if (!valid.length) return null;
    const acc = new Array(DIM).fill(0);
    for (const v of valid) {
      for (let i = 0; i < DIM; i++) acc[i] += v[i];
    }
    for (let i = 0; i < DIM; i++) acc[i] /= valid.length;
    return l2Normalize(acc);
  }

  async function recordSample(durationMs, onLevel) {
    const ms = Math.max(1200, Math.min(4500, Number(durationMs) || 2600));
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Microphone access unavailable on this device.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const chunks = [];
    let totalLen = 0;
    proc.onaudioprocess = (ev) => {
      const inp = ev.inputBuffer.getChannelData(0);
      const copy = new Float32Array(inp.length);
      copy.set(inp);
      chunks.push(copy);
      totalLen += copy.length;
      if (typeof onLevel === "function") onLevel(computeRms(copy));
    };
    src.connect(proc);
    proc.connect(ctx.destination);
    await new Promise((r) => setTimeout(r, ms));
    try { proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); ctx.close(); } catch {}
    const merged = new Float32Array(totalLen);
    let pos = 0;
    for (const c of chunks) { merged.set(c, pos); pos += c.length; }
    const emb = extractEmbedding(merged, ctx.sampleRate || 16000);
    if (!emb) throw new Error("Voice was too quiet. Please speak normally and try again.");
    return { vector: emb, rms: computeRms(merged) };
  }

  function verifySpeaker(pcmFloat32, sampleRate, vpConfig) {
    const cfg = vpConfig || {};
    if (!cfg.enabled || !cfg.owner || !Array.isArray(cfg.owner.vector)) {
      return { role: "owner", score: 1.0, enforced: false };
    }
    const emb = extractEmbedding(pcmFloat32, sampleRate);
    if (!emb) return { role: "unknown_quiet", score: 0, enforced: true };

    const ownerScore = cosineSimilarity(emb, cfg.owner.vector);
    const partnerScore = (cfg.partner && Array.isArray(cfg.partner.vector))
      ? cosineSimilarity(emb, cfg.partner.vector)
      : 0;
    const ownerThresh = Number(cfg.ownerThreshold) || 0.80;
    const partnerThresh = Number(cfg.partnerThreshold) || 0.78;

    if (ownerScore >= ownerThresh && ownerScore >= partnerScore - 0.02) {
      return { role: "owner", name: cfg.owner.name || "Owner", score: Number(ownerScore.toFixed(3)), enforced: true };
    }
    if (partnerScore >= partnerThresh) {
      return { role: "partner", name: (cfg.partner && cfg.partner.name) || "Partner", score: Number(partnerScore.toFixed(3)), enforced: true };
    }
    return { role: "stranger", score: Number(Math.max(ownerScore, partnerScore).toFixed(3)), enforced: true };
  }

  function detectWhisper(rms) {
    return rms >= 0.006 && rms <= 0.032;
  }

  window.CaliVoiceprint = {
    DIM,
    computeRms,
    extractEmbedding,
    mergeEmbeddings,
    cosineSimilarity,
    recordSample,
    verifySpeaker,
    detectWhisper
  };
})();
