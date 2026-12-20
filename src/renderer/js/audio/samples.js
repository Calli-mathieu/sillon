// Cache des tampons audio des samples (chargés depuis le disque).

import { decodeAiff } from './wav.js';

export class SampleStore {
  constructor(ctx) {
    this.ctx = ctx;
    this.map = new Map();
    this.onload = () => {};
  }

  get(id) { return this.map.get(id); }

  _entry(buffer) {
    let rev = null, peaks = null;
    return {
      buffer,
      reversed: () => {
        if (!rev) {
          rev = this.ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
          for (let c = 0; c < buffer.numberOfChannels; c++) rev.getChannelData(c).set(Float32Array.from(buffer.getChannelData(c)).reverse());
        }
        return rev;
      },
      /** Crêtes min/max pour dessiner la forme d'onde (n colonnes). */
      peaks: (n = 400) => {
        if (peaks && peaks.length === n * 2) return peaks;
        const d = buffer.getChannelData(0), block = Math.max(1, Math.floor(d.length / n));
        peaks = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
          let lo = 0, hi = 0;
          const end = Math.min(d.length, (i + 1) * block);
          for (let j = i * block; j < end; j += Math.max(1, Math.floor(block / 64))) { const x = d[j]; if (x < lo) lo = x; if (x > hi) hi = x; }
          peaks[i * 2] = lo; peaks[i * 2 + 1] = hi;
        }
        return peaks;
      },
      peak: () => {
        let m = 0;
        for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i]); if (x > m) m = x; } }
        return m;
      },
    };
  }

  async decode(arrayBuffer) {
    const aiff = decodeAiff(arrayBuffer, this.ctx);
    if (aiff) return aiff;
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  put(id, buffer) {
    this.map.set(id, this._entry(buffer));
    this.onload(id);
  }

  /** Charge les samples du projet qui ne sont pas encore en mémoire. */
  async loadMissing(project) {
    const missing = [];
    for (const s of project.samples) {
      if (this.map.has(s.id)) continue;
      this.map.set(s.id, { buffer: null });
      try {
        const data = await window.api.readFile(s.path);
        this.put(s.id, await this.decode(data));
      } catch (e) {
        this.map.delete(s.id);
        missing.push(s.name);
      }
    }
    return missing;
  }

  clear() { this.map.clear(); }
}
