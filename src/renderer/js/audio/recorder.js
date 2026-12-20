// Enregistrement depuis la carte son ou le micro.

export class Recorder {
  constructor(ctx) {
    this.ctx = ctx;
    this.deviceId = localStorage.getItem('inputDevice') || '';
    this.active = false;
    this.level = 0;
    this.ready = null;
  }

  async devices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  }

  setDevice(id) {
    this.deviceId = id;
    localStorage.setItem('inputDevice', id);
  }

  /** Ouvre l'entrée audio choisie (demande l'autorisation du système si nécessaire). */
  async _openStream() {
    const ok = await window.api.micAccess();
    if (!ok) throw new Error("Accès au micro refusé. Autorisez l'application dans Réglages Système > Confidentialité et sécurité > Micro.");
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (this.deviceId) audio.deviceId = { exact: this.deviceId };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      if (!this.deviceId) throw e;
      delete audio.deviceId; // l'entrée mémorisée n'est plus branchée
      return navigator.mediaDevices.getUserMedia({ audio });
    }
  }

  async start() {
    if (this.active) return;
    this.stream = await this._openStream();
    this.ready ||= this.ctx.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url));
    await this.ready;
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.chunks = [];
    this.firstTime = null;
    this.node.port.onmessage = (e) => {
      if (this.firstTime === null) this.firstTime = e.data.time;
      this.chunks.push(e.data.chans);
      this.level = Math.max(e.data.peak, this.level * 0.9);
    };
    this.source.connect(this.node);
    this.active = true;
  }

  /** Arrête et retourne { channels, sampleRate, startTime } (startTime en temps audio). */
  stop() {
    if (!this.active) return null;
    this.active = false;
    this.level = 0;
    this.node.port.postMessage('stop');
    this.source.disconnect();
    for (const t of this.stream.getTracks()) t.stop();
    const nc = this.chunks.length ? this.chunks[0].length : 1;
    const total = this.chunks.reduce((n, c) => n + c[0].length, 0);
    const channels = [];
    for (let c = 0; c < nc; c++) {
      const out = new Float32Array(total);
      let o = 0;
      for (const chunk of this.chunks) { out.set(chunk[Math.min(c, chunk.length - 1)], o); o += chunk[0].length; }
      channels.push(out);
    }
    // Une entrée mono livrée sur deux canaux identiques reste en mono.
    const result = { channels, sampleRate: this.ctx.sampleRate, startTime: this.firstTime ?? this.ctx.currentTime };
    this.chunks = [];
    return total ? result : null;
  }
}
