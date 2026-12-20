import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, parsePitch, parseRoot, songLength } from '../src/core/model.js';
import { applyCommand, starterProject, summarize, resolve } from '../src/core/commands.js';
import { collectEvents } from '../src/core/schedule.js';

const run = (p, ...cmds) => cmds.map((c) => applyCommand(p, c));

test('parsePitch et parseRoot', () => {
  assert.equal(parsePitch('C4'), 60);
  assert.equal(parsePitch('A4'), 69);
  assert.equal(parsePitch('Bb2'), 46);
  assert.equal(parsePitch(36), 36);
  assert.throws(() => parsePitch('H9'));
  assert.equal(parseRoot('F#'), 6);
  assert.equal(parseRoot('Bb'), 10);
  assert.equal(parseRoot('sol'), 7);
});

test('projet de départ', () => {
  const p = starterProject();
  assert.equal(p.channels.length, 6);
  assert.deepEqual(p.channels.map((c) => c.type), ['drum', 'drum', 'drum', 'drum', 'bass808', 'synth']);
  assert.equal(p.patterns.length, 1);
  assert.equal(p.patterns[0].length, 16);
});

test('références par nom, même approximatif', () => {
  const p = starterProject();
  assert.equal(resolve(p.channels, 'kick', 'Canal').params.kind, 'kick');
  assert.equal(resolve(p.channels, '808', 'Canal').type, 'bass808');
  assert.throws(() => resolve(p.channels, 'violon', 'Canal'), /introuvable/);
  assert.equal(resolve(p.channels, 'hi-hat', 'Canal').params.kind, 'hat');
  assert.throws(() => resolve(p.channels, 'a', 'Canal'), /ambigu/);
});

test('set_steps, add_notes et extension du pattern', () => {
  const p = starterProject();
  run(p, { type: 'set_steps', channel: 'Kick', steps: 'x---x---x---x---' });
  const kick = p.channels[0].id;
  assert.deepEqual(p.patterns[0].notes[kick].map((n) => n.start), [0, 4, 8, 12]);
  run(p, { type: 'add_notes', channel: 'Pluck', notes: [{ pitch: 'C4', start: 0, dur: 2 }, { pitch: 'Eb4', start: 30, dur: 2 }] });
  assert.equal(p.patterns[0].length, 32);
  run(p, { type: 'toggle_step', channel: 'Kick', step: 4 });
  assert.deepEqual(p.patterns[0].notes[kick].map((n) => n.start), [0, 8, 12]);
});

test('sampler à partir d un sample nommé', () => {
  const p = createProject();
  run(p, { type: 'add_sample', name: 'guitare_nylon', path: '/x/g.wav', duration: 2 });
  const [r] = run(p, { type: 'add_channel', sample: 'guitare nylon' });
  const c = p.channels.find((x) => x.id === r.id);
  assert.equal(c.type, 'sampler');
  assert.equal(c.params.sampleId, p.samples[0].id);
  assert.equal(c.name, 'guitare_nylon');
});

test('playlist : clips, boucle du pattern dans le clip, longueur du morceau', () => {
  const p = starterProject();
  run(p, { type: 'set_steps', channel: 'Kick', steps: [0, 8] }, { type: 'add_clip', pattern: 'Pattern 1', startBar: 2, bars: 2 });
  assert.equal(p.playlist.clips[0].start, 16);
  assert.equal(songLength(p), 48);
  const ev = collectEvents(p, 0, 64, 'song');
  assert.deepEqual(ev.map((e) => e.step), [16, 24, 32, 40]);
  assert.deepEqual(collectEvents(p, 24, 33, 'song').map((e) => e.step), [24, 32]);
  assert.deepEqual(collectEvents(p, 0, 16, 'pattern').map((e) => e.step), [0, 8]);
});

test('clips audio : départ en cours de clip', () => {
  const p = createProject();
  run(p, { type: 'set_bpm', bpm: 120 }, { type: 'add_sample', name: 'voix', path: '/v.wav', duration: 4 }, { type: 'add_clip', sample: 'voix', start: 8 });
  assert.equal(p.playlist.clips[0].length, 32);
  assert.equal(collectEvents(p, 16, 20, 'song').length, 0);
  const [e] = collectEvents(p, 16, 20, 'song', { includeStarted: true });
  assert.equal(e.offset, 8);
  assert.equal(e.length, 24);
});

test('mixeur et effets', () => {
  const p = starterProject();
  const [t] = run(p, { type: 'add_mixer_track', name: 'Batterie', channels: ['Kick', 'Snare'] });
  assert.equal(p.channels[0].mixerTrack, t.id);
  run(p, { type: 'add_effect', track: 'Batterie', effectType: 'reverb', params: { mix: 0.4 } });
  run(p, { type: 'update_effect', track: 'Batterie', effect: 'reverb', params: { size: 99 } });
  assert.equal(p.mixer.tracks[1].effects[0].params.size, 8);
  assert.throws(() => run(p, { type: 'add_effect', track: 'Batterie', effectType: 'flanger' }), /inconnu/);
  assert.throws(() => run(p, { type: 'update_effect', track: 'Batterie', effect: 'reverb', params: { zzz: 1 } }), /inconnu/);
  run(p, { type: 'remove_mixer_track', track: 'Batterie' });
  assert.equal(p.channels[0].mixerTrack, 'master');
});

test('suppression en cascade', () => {
  const p = starterProject();
  run(p, { type: 'set_steps', channel: 'Kick', steps: [0] }, { type: 'add_clip', pattern: 'Pattern 1' });
  const kick = p.channels[0].id;
  run(p, { type: 'remove_channel', channel: 'Kick' });
  assert.equal(p.patterns[0].notes[kick], undefined);
  run(p, { type: 'remove_pattern', pattern: 'Pattern 1' });
  assert.equal(p.playlist.clips.length, 0);
});

test('résumé pour l assistant', () => {
  const p = starterProject();
  run(p, { type: 'set_steps', channel: 'Kick', steps: [0, 4] });
  const s = summarize(p, { pattern: 'Pattern 1' });
  assert.equal(s.patterns[0].noteCounts[p.channels[0].id], 2);
  assert.equal(s.patterns[0].notes[p.channels[0].id].length, 2);
  assert.equal(s.key.root, 'C');
  assert.throws(() => applyCommand(p, { type: 'nope' }), /Commande inconnue/);
});
