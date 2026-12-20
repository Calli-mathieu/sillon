// Encodage WAV PCM 16 bits et lecture AIFF (non décodé nativement par Chromium).

export function encodeWav(channels, sampleRate) {
  const n = channels[0].length, nc = channels.length;
  const buf = new ArrayBuffer(44 + n * nc * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nc * 2, true);
  v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return buf;
}

export function audioBufferToWav(ab) {
  const chans = [];
  for (let c = 0; c < ab.numberOfChannels; c++) chans.push(ab.getChannelData(c));
  return encodeWav(chans, ab.sampleRate);
}

function readExtended(v, o) {
  const exp = ((v.getUint8(o) & 0x7f) << 8) | v.getUint8(o + 1);
  const hi = v.getUint32(o + 2), lo = v.getUint32(o + 6);
  if (exp === 0 && hi === 0 && lo === 0) return 0;
  return (hi * Math.pow(2, exp - 16383 - 31)) + (lo * Math.pow(2, exp - 16383 - 63));
}

/** Décode un AIFF PCM non compressé. Retourne null si le fichier n'en est pas un. */
export function decodeAiff(arrayBuffer, ctx) {
  const v = new DataView(arrayBuffer);
  const id = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (v.byteLength < 12 || id(0) !== 'FORM' || !['AIFF', 'AIFC'].includes(id(8))) return null;
  let o = 12, nc = 0, frames = 0, bits = 0, rate = 0, data = -1, little = false;
  while (o + 8 <= v.byteLength) {
    const cid = id(o), size = v.getUint32(o + 4);
    if (cid === 'COMM') {
      nc = v.getUint16(o + 8); frames = v.getUint32(o + 10); bits = v.getUint16(o + 14); rate = readExtended(v, o + 16);
      if (size > 18) { const comp = id(o + 26); if (comp === 'sowt') little = true; else if (comp !== 'NONE') return null; }
    } else if (cid === 'SSND') data = o + 16 + v.getUint32(o + 8);
    o += 8 + size + (size % 2);
  }
  if (!nc || data < 0 || !rate) return null;
  const bytes = bits / 8;
  frames = Math.min(frames, Math.floor((v.byteLength - data) / (bytes * nc)));
  const out = ctx.createBuffer(nc, Math.max(1, frames), rate);
  for (let c = 0; c < nc; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < frames; i++) {
      const p = data + (i * nc + c) * bytes;
      if (bytes === 1) d[i] = v.getInt8(p) / 128;
      else if (bytes === 2) d[i] = v.getInt16(p, little) / 32768;
      else if (bytes === 3) {
        const b0 = v.getUint8(p), b1 = v.getUint8(p + 1), b2 = v.getUint8(p + 2);
        let x = little ? (b2 << 16) | (b1 << 8) | b0 : (b0 << 16) | (b1 << 8) | b2;
        if (x & 0x800000) x |= ~0xffffff;
        d[i] = x / 8388608;
      } else d[i] = v.getInt32(p, little) / 2147483648;
    }
  }
  return out;
}
