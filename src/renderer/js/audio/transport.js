// Transport : planifie les événements un peu en avance sur l'horloge audio.

import { stepSeconds, songLength, stepsPerBar } from '../../../core/model.js';
import { collectEvents } from '../../../core/schedule.js';

const LOOKAHEAD = 0.12;
const TICK_MS = 25;

export class Transport {
  constructor(graph, getProject) {
    this.graph = graph;
    this.getProject = getProject;
    this.playing = false;
    this.metronome = false;
    this.recording = false; // en enregistrement, le morceau ne boucle pas
    this.pos = 0;           // position (pas) jusqu'où tout est planifié
    this.cursorTime = 0;    // temps audio correspondant à pos
    this.segments = [];     // historique (time, pos, stepDur) pour afficher la tête de lecture
    this.startPos = 0;
    this.onstate = () => {};
  }

  _range(p) {
    if (p.mode === 'pattern') {
      const pt = p.patterns.find((x) => x.id === p.currentPatternId) || p.patterns[0];
      return [0, pt ? pt.length : stepsPerBar(p)];
    }
    if (this.recording) return [0, Infinity];
    if (p.loop.enabled) return [p.loop.start, p.loop.end];
    return [0, songLength(p)];
  }

  async play(from) {
    const ctx = this.graph.ctx;
    if (ctx.state !== 'running') await ctx.resume();
    if (this.playing) this.stop(false);
    const p = this.getProject();
    const [a, b] = this._range(p);
    this.pos = from ?? this.startPos;
    if (this.pos < a || this.pos >= b) this.pos = a;
    this.cursorTime = ctx.currentTime + 0.06;
    this.segments = [];
    this.first = true;
    this.playing = true;
    this.playStartTime = this.cursorTime;
    this.playStartPos = this.pos;
    this.timer = setInterval(() => this._tick(), TICK_MS);
    this._tick();
    this.onstate();
  }

  stop(notify = true) {
    clearInterval(this.timer);
    this.playing = false;
    this.graph.stopAll();
    if (notify) this.onstate();
  }

  toggle() { return this.playing ? this.stop() : this.play(); }

  _tick() {
    const ctx = this.graph.ctx;
    const horizon = ctx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (this.cursorTime < horizon && guard++ < 64) {
      const p = this.getProject();
      const sd = stepSeconds(p.bpm);
      const [a, b] = this._range(p);
      if (this.pos >= b || this.pos < a) { this.pos = a; this.first = p.mode === 'song'; }
      const to = Math.min(b, this.pos + (horizon - this.cursorTime) / sd + 0.0001);
      const events = collectEvents(p, this.pos, to, p.mode, { includeStarted: this.first });
      this.first = false;
      for (const ev of events) {
        const t = this.cursorTime + (ev.step - this.pos) * sd;
        if (ev.type === 'note') this.graph.playNote(ev.channelId, ev.pitch, ev.vel, t, ev.dur * sd);
        else this.graph.playClip(ev.clip, t, ev.offset, ev.length);
      }
      if (this.metronome) {
        for (let s = Math.ceil(this.pos / 4 - 1e-6) * 4; s < to; s += 4) {
          if (s >= this.pos) this.graph.click(this.cursorTime + (s - this.pos) * sd, s % stepsPerBar(p) === 0);
        }
      }
      this.segments.push({ time: this.cursorTime, pos: this.pos, sd });
      if (this.segments.length > 200) this.segments.splice(0, 100);
      this.cursorTime += (to - this.pos) * sd;
      this.pos = to;
    }
  }

  /** Position affichée (pas), calée sur ce qui sort réellement des enceintes. */
  position() {
    if (!this.playing) return this.startPos;
    const now = this.graph.ctx.currentTime - (this.graph.ctx.outputLatency || 0);
    for (let i = this.segments.length - 1; i >= 0; i--) {
      const s = this.segments[i];
      if (s.time <= now) return s.pos + (now - s.time) / s.sd;
    }
    return this.segments.length ? this.segments[0].pos : this.startPos;
  }

  setStart(pos) {
    this.startPos = Math.max(0, pos);
    if (this.playing) this.play(this.startPos);
    else this.onstate();
  }
}
