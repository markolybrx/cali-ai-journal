/**
 * Cali v1.2.0 — Off-Main-Thread 16kHz Int16 PCM Mic Capture Worklet
 * Prevents UI/Canvas frames from causing Live Voice & Camera Guide audio stutters.
 */
class CaliPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(2048);
    this._idx = 0;
  }

  process(inputs) {
    const input = inputs && inputs[0] && inputs[0][0];
    if (!input || !input.length) return true;
    for (let i = 0; i < input.length; i++) {
      this._buf[this._idx++] = input[i];
      if (this._idx >= this._buf.length) {
        const ratio = sampleRate / 16000;
        const outLen = Math.max(1, Math.floor(this._buf.length / ratio));
        const pcm = new Int16Array(outLen);
        for (let j = 0; j < outLen; j++) {
          const v = Math.max(-1, Math.min(1, this._buf[Math.floor(j * ratio)] || 0));
          pcm[j] = v < 0 ? v * 0x8000 : v * 0x7FFF;
        }
        this.port.postMessage(pcm.buffer, [pcm.buffer]);
        this._idx = 0;
      }
    }
    return true;
  }
}

registerProcessor("cali-pcm-processor", CaliPcmProcessor);
