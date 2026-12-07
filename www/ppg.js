(function () {
  "use strict";

  let activeStop = null;

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  function analyzeSignal(samples, timestamps) {
    if (!samples || samples.length < 75) return null;
    const n = samples.length;
    const durSec = Math.max(1, (timestamps[n - 1] - timestamps[0]) / 1000);
    const fs = (n - 1) / durSec;
    if (fs < 10 || fs > 90) return null;

    const win = Math.max(5, Math.round(fs * 0.7));
    const detrended = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      const a = Math.max(0, i - win), b = Math.min(n - 1, i + win);
      for (let k = a; k <= b; k++) { s += samples[k]; c++; }
      detrended[i] = samples[i] - (s / c);
    }

    const smooth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let s = 0, c = 0;
      for (let k = a; k <= b; k++) { s += detrended[k]; c++; }
      smooth[i] = s / c;
    }

    const minLag = Math.max(4, Math.floor(fs * 60 / 185));
    const maxLag = Math.min(Math.floor(n * 0.45), Math.ceil(fs * 60 / 45));
    let bestLag = -1, bestVal = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < n - lag; i++) sum += smooth[i] * smooth[i + lag];
      const norm = sum / (n - lag);
      if (norm > bestVal) { bestVal = norm; bestLag = lag; }
    }
    if (bestLag < 0) return null;
    const bpm = Math.round((fs * 60) / bestLag);
    if (bpm < 45 || bpm > 190) return null;

    const peaks = [];
    const minDist = Math.max(5, Math.round(bestLag * 0.65));
    let stdSum = 0;
    for (let i = 0; i < n; i++) stdSum += smooth[i] * smooth[i];
    const thresh = Math.sqrt(stdSum / n) * 0.35;
    for (let i = 2; i < n - 2; i++) {
      if (smooth[i] > thresh && smooth[i] >= smooth[i - 1] && smooth[i] >= smooth[i + 1]) {
        if (!peaks.length || (i - peaks[peaks.length - 1]) >= minDist) peaks.push(i);
      }
    }
    let hrv = null;
    if (peaks.length >= 4) {
      const ibis = [];
      for (let i = 1; i < peaks.length; i++) {
        const dt = timestamps[peaks[i]] - timestamps[peaks[i - 1]];
        if (dt >= 320 && dt <= 1400) ibis.push(dt);
      }
      if (ibis.length >= 3) {
        let sq = 0;
        for (let i = 1; i < ibis.length; i++) { const d = ibis[i] - ibis[i - 1]; sq += d * d; }
        hrv = Math.min(180, Math.max(10, Math.round(Math.sqrt(sq / (ibis.length - 1)))));
      }
    }
    return { bpm, hrv };
  }

  window.CaliPulseScanner = {
    stop() {
      if (typeof activeStop === "function") {
        try { activeStop(); } catch {}
        activeStop = null;
      }
    },

    async start(opts) {
      this.stop();
      const o = opts || {};
      const canvas = o.canvas;
      const durationMs = Math.max(8000, Math.min(16000, Number(o.durationMs) || 12000));
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera access is unavailable on this device.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 176 }, height: { ideal: 144 }, frameRate: { ideal: 30 } },
        audio: false
      });

      const track = stream.getVideoTracks()[0];
      let usedNativeTorch = false;
      try {
        if (track && track.applyConstraints) {
          await track.applyConstraints({ advanced: [{ torch: true }] });
        }
      } catch {
        const { CaliAndroidData } = getPlugins();
        if (CaliAndroidData && CaliAndroidData.setTorch) {
          CaliAndroidData.setTorch({ enabled: true }).then(() => { usedNativeTorch = true; }).catch(() => {});
        }
      }

      const video = document.createElement("video");
      video.setAttribute("playsinline", "true");
      video.muted = true;
      video.srcObject = stream;
      await video.play();

      const sampleCvs = document.createElement("canvas");
      sampleCvs.width = 40;
      sampleCvs.height = 40;
      const sCtx = sampleCvs.getContext("2d", { willReadFrequently: true });
      const waveCtx = canvas ? canvas.getContext("2d") : null;

      const vals = [];
      const times = [];
      let rafId = 0;
      let alive = true;
      const startTs = performance.now();

      const cleanup = () => {
        if (!alive) return;
        alive = false;
        cancelAnimationFrame(rafId);
        try {
          if (track && track.applyConstraints) track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
        } catch {}
        if (usedNativeTorch) {
          const { CaliAndroidData } = getPlugins();
          if (CaliAndroidData && CaliAndroidData.setTorch) CaliAndroidData.setTorch({ enabled: false }).catch(() => {});
        }
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        activeStop = null;
      };
      activeStop = cleanup;

      function drawWave(fingerOk) {
        if (!waveCtx || !canvas) return;
        const rect = canvas.getBoundingClientRect();
        const W = Math.max(160, Math.round(rect.width || 280));
        const H = Math.max(64, Math.round(rect.height || 88));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
          canvas.width = Math.round(W * dpr);
          canvas.height = Math.round(H * dpr);
        }
        waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        waveCtx.clearRect(0, 0, W, H);
        const recent = vals.slice(-90);
        if (recent.length < 4) return;
        let minV = Infinity, maxV = -Infinity;
        for (let i = 0; i < recent.length; i++) {
          if (recent[i] < minV) minV = recent[i];
          if (recent[i] > maxV) maxV = recent[i];
        }
        const span = Math.max(0.4, maxV - minV);
        waveCtx.strokeStyle = fingerOk ? (o.strokeColor || "#CBD5E1") : "rgba(251,113,133,0.65)";
        waveCtx.lineWidth = 2;
        waveCtx.lineCap = "round";
        waveCtx.beginPath();
        for (let i = 0; i < recent.length; i++) {
          const x = (i / Math.max(1, recent.length - 1)) * W;
          const y = H - 10 - ((recent[i] - minV) / span) * (H - 20);
          if (i === 0) waveCtx.moveTo(x, y); else waveCtx.lineTo(x, y);
        }
        waveCtx.stroke();
      }

      const tick = () => {
        if (!alive) return;
        const now = performance.now();
        const elapsed = now - startTs;
        if (video.readyState >= 2) {
          sCtx.drawImage(video, 0, 0, 40, 40);
          const data = sCtx.getImageData(0, 0, 40, 40).data;
          let rSum = 0, gSum = 0, bSum = 0;
          const px = data.length / 4;
          for (let i = 0; i < data.length; i += 4) {
            rSum += data[i]; gSum += data[i + 1]; bSum += data[i + 2];
          }
          const rAvg = rSum / px, gAvg = gSum / px, bAvg = bSum / px;
          const fingerOk = rAvg > 75 && rAvg > gAvg * 1.18 && rAvg > bAvg * 1.15;
          if (fingerOk) {
            vals.push(rAvg);
            times.push(now);
          }
          drawWave(fingerOk);
          const live = vals.length >= 75 ? analyzeSignal(vals.slice(-180), times.slice(-180)) : null;
          if (typeof o.onProgress === "function") {
            o.onProgress({
              progress: Math.min(1, elapsed / durationMs),
              fingerOk,
              liveBpm: live ? live.bpm : null,
              liveHrv: live ? live.hrv : null
            });
          }
        }
        if (elapsed >= durationMs) {
          const finalRes = analyzeSignal(vals, times);
          cleanup();
          if (typeof o.onComplete === "function") {
            o.onComplete(finalRes || { error: "Keep fingertip gently covering both rear camera lens and flash, then retry." });
          }
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return { stop: cleanup };
    }
  };
})();
