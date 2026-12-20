// Capture PCM brute de l'entrée audio (sans compression).
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = true;
    this.port.onmessage = (e) => { if (e.data === 'stop') this.active = false; };
  }
  process(inputs) {
    const input = inputs[0];
    if (this.active && input && input.length) {
      const chans = input.map((c) => c.slice());
      let peak = 0;
      for (let i = 0; i < chans[0].length; i++) { const v = Math.abs(chans[0][i]); if (v > peak) peak = v; }
      this.port.postMessage({ chans, peak, time: currentTime });
    }
    return this.active;
  }
}
registerProcessor('capture', CaptureProcessor);
