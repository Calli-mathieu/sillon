import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lufs, bandLevels, measure, conflicts } from '../src/core/metrics.js';

const FS = 44100;
const sine = (f, amp, secs = 3) => Float32Array.from({ length: FS * secs }, (_, i) => amp * Math.sin(2 * Math.PI * f * i / FS));

test('LUFS : une sinusoïde 1 kHz pleine échelle en stéréo vaut environ -0,7 LUFS… mono -3,01', () => {
  // Référence BS.1770 : sinus 997 Hz à 0 dBFS sur un canal = -3,01 LKFS.
  assert.ok(Math.abs(lufs([sine(997, 1)], FS) - -3.01) < 0.15, String(lufs([sine(997, 1)], FS)));
  assert.ok(Math.abs(lufs([sine(997, 1), sine(997, 1)], FS) - 0) < 0.15);
  // -20 dB d'amplitude = -20 LU.
  assert.ok(Math.abs(lufs([sine(997, 0.1)], FS) - -23.01) < 0.15);
});

test('LUFS : la pondération atténue les graves', () => {
  assert.ok(lufs([sine(50, 0.5)], FS) < lufs([sine(1000, 0.5)], FS) - 3);
});

test('bandes : l énergie tombe dans la bonne bande', () => {
  const b = bandLevels(sine(45, 0.5), FS);
  assert.equal(Object.entries(b).sort((x, y) => y[1] - x[1])[0][0], 'sub');
  const m = bandLevels(sine(1000, 1), FS);
  assert.equal(Object.entries(m).sort((x, y) => y[1] - x[1])[0][0], 'mid');
  assert.ok(Math.abs(m.mid - -3) < 0.5, String(m.mid));
  assert.ok(m.sub < -60);
});

test('mesures : crête, stéréo, écrêtage', () => {
  const l = sine(440, 0.5), r = sine(440, 0.5);
  const m = measure([l, r], FS);
  assert.ok(Math.abs(m.peakDb - -6) < 0.1);
  assert.ok(Math.abs(m.rmsDb - -9) < 0.1);
  assert.equal(m.stereoCorrelation, 1);
  assert.equal(m.clippedSamples, 0);
  const anti = measure([l, Float32Array.from(l, (v) => -v)], FS);
  assert.equal(anti.stereoCorrelation, -1);
  assert.ok(measure([sine(440, 1.2).map((v) => Math.max(-1, Math.min(1, v)))], FS).peakDb > -0.1);
});

test('conflits : kick et 808 dans le sub', () => {
  const items = [
    { name: 'Kick', bands: bandLevels(sine(50, 0.6), FS) },
    { name: '808', bands: bandLevels(sine(45, 0.5), FS) },
    { name: 'Hat', bands: bandLevels(sine(9000, 0.3), FS) },
  ];
  const c = conflicts(items);
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].a, c[0].b, c[0].band], ['Kick', '808', 'sub']);
});
