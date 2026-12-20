// Piano roll : édition des notes d'un canal dans le pattern courant.

import { h, clear, fill, select, fitCanvas, drag, hscroll } from '../dom.js';
import { stepsPerBar, inScale, pitchName } from '../../../core/model.js';

const KEYS = 54, ROW = 13, VEL_H = 54, HEAD = 16;
const BLACK = [1, 3, 6, 8, 10];

export function mountPianoRoll(el, app) {
  const view = { stepW: 22, sx: 0, sy: (127 - 78) * ROW, snap: 1, lastDur: 2, channel: null };
  const bar = h('div', { class: 'bar' });
  const canvas = h('canvas');
  const playhead = h('div', { class: 'playhead' });
  const wrap = h('div', { class: 'canvas-wrap' }, canvas, playhead);
  el.append(bar, wrap);
  new ResizeObserver(() => draw()).observe(wrap);

  const P = () => app.store.project;
  const pattern = () => P().patterns.find((x) => x.id === P().currentPatternId);
  const channel = () => P().channels.find((c) => c.id === app.view.channelId) || P().channels[0];
  const notes = () => { const pt = pattern(), c = channel(); return (pt && c && pt.notes[c.id]) || []; };
  const xOf = (step) => KEYS + step * view.stepW - view.sx;
  const stepAt = (x) => (x - KEYS + view.sx) / view.stepW;
  const yOf = (pitch) => HEAD + (127 - pitch) * ROW - view.sy;
  const pitchAt = (y) => 127 - Math.floor((y - HEAD + view.sy) / ROW);
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const gridH = () => canvas.clientHeight - VEL_H;
  const scrollbar = hscroll(wrap,
    () => ({ pos: view.sx, view: canvas.clientWidth - KEYS, total: ((pattern() ? pattern().length : 16) + 16) * view.stepW, left: KEYS }),
    (pos) => { view.sx = pos; draw(); });

  function noteAt(x, y) {
    if (x < KEYS || y < HEAD || y > gridH()) return null;
    const s = stepAt(x), p = pitchAt(y);
    const list = notes();
    for (let i = list.length - 1; i >= 0; i--) { const n = list[i]; if (n.pitch === p && s >= n.start && s < n.start + n.dur) return n; }
    return null;
  }

  function renderBar() {
    const p = P(), c = channel(), pt = pattern();
    fill(bar, 
      h('span', { class: 'dim' }, 'Canal'),
      select(p.channels.map((x) => [x.id, x.name]), c ? c.id : '', (v) => app.selectChannel(v)),
      h('span', { class: 'dim' }, 'Grille'),
      select([[4, '1 temps'], [2, '1/2 temps'], [1, '1 pas (double-croche)'], [0.5, '1/2 pas'], [0.25, '1/4 pas'], [4 / 3, 'Triolet de croches']], view.snap, (v) => { view.snap = Number(v); draw(); }),
      h('button', { class: 'btn small', title: 'Monter d\'une octave', disabled: !c, onclick: () => app.run(() => app.store.dispatch({ type: 'transpose_notes', channel: c.id, semitones: 12 })) }, 'Octave +'),
      h('button', { class: 'btn small', title: 'Descendre d\'une octave', disabled: !c, onclick: () => app.run(() => app.store.dispatch({ type: 'transpose_notes', channel: c.id, semitones: -12 })) }, 'Octave −'),
      h('button', { class: 'btn small danger', disabled: !c, onclick: () => app.run(() => app.store.dispatch({ type: 'clear_notes', channel: c.id })) }, 'Effacer'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'dim' }, pt ? 'Clic : ajouter · glisser : déplacer · bord droit : durée · clic droit : supprimer · bas : vélocité' : 'Aucun pattern'),
    );
  }

  /** Centre la vue verticale sur les notes existantes quand on change de canal. */
  function focus() {
    const list = notes(), c = channel();
    const center = list.length ? list.reduce((a, n) => a + n.pitch, 0) / list.length : c && c.type === 'bass808' ? 36 : 64;
    view.sy = Math.max(0, (127 - center) * ROW - (gridH() - HEAD) / 2);
  }

  function draw() {
    const { ctx, w, h: H } = fitCanvas(canvas);
    if (!w) return;
    scrollbar.update();
    const p = P(), pt = pattern(), c = channel(), spb = stepsPerBar(p);
    const gh = H - VEL_H;
    view.sy = Math.max(0, Math.min(view.sy, 128 * ROW - (gh - HEAD)));
    ctx.fillStyle = '#17191e'; ctx.fillRect(0, 0, w, H);
    // Lignes de hauteur
    for (let pitch = pitchAt(HEAD) ; pitch >= 0; pitch--) {
      const y = yOf(pitch);
      if (y > gh) break;
      const pc = pitch % 12;
      const scale = inScale(pitch, p.key);
      ctx.fillStyle = pc === p.key.root ? '#272c38' : scale ? '#20232b' : '#191b20';
      ctx.fillRect(KEYS, y, w - KEYS, ROW - 1);
    }
    // Grille temporelle
    const len = pt ? pt.length : spb;
    const sub = view.stepW >= 16 ? 1 : 4;
    for (let s = Math.max(0, Math.floor(stepAt(KEYS))); xOf(s) < w; s += sub) {
      const x = Math.round(xOf(s)) + 0.5;
      ctx.strokeStyle = s % spb === 0 ? '#444b5a' : s % 4 === 0 ? '#30353f' : '#23262d';
      ctx.beginPath(); ctx.moveTo(x, HEAD); ctx.lineTo(x, H); ctx.stroke();
    }
    // Au-delà de la fin du pattern
    const endX = xOf(len);
    if (endX < w) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(Math.max(KEYS, endX), HEAD, w - endX, H - HEAD); }
    // Notes
    const color = c ? c.color : '#ff8a4c';
    for (const n of notes()) {
      const x = xOf(n.start), y = yOf(n.pitch), nw = Math.max(3, n.dur * view.stepW - 1);
      if (x + nw < KEYS || x > w) continue;
      if (y >= HEAD - ROW && y < gh) {
        ctx.globalAlpha = 0.45 + n.vel * 0.55; ctx.fillStyle = color;
        ctx.fillRect(x, y, nw, ROW - 1);
        ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(x, y, 2, ROW - 1);
      }
      // Vélocité
      ctx.fillStyle = color;
      const vh = n.vel * (VEL_H - 10);
      ctx.fillRect(x, H - vh - 2, 3, vh); ctx.fillRect(x - 1, H - vh - 4, 5, 3);
    }
    // Séparateur de la zone de vélocité
    ctx.fillStyle = '#1c1f26'; ctx.fillRect(0, gh, KEYS, VEL_H);
    ctx.strokeStyle = '#3a404d'; ctx.beginPath(); ctx.moveTo(0, gh + 0.5); ctx.lineTo(w, gh + 0.5); ctx.stroke();
    ctx.fillStyle = '#9097a5'; ctx.font = '10px -apple-system, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText('Vélocité', 6, gh + VEL_H / 2);
    // Clavier
    ctx.fillStyle = '#1c1f26'; ctx.fillRect(0, 0, KEYS, gh);
    for (let pitch = pitchAt(HEAD); pitch >= 0; pitch--) {
      const y = yOf(pitch);
      if (y > gh) break;
      if (y < HEAD - ROW) continue;
      const pc = pitch % 12;
      ctx.fillStyle = BLACK.includes(pc) ? '#22252c' : '#d9dbe0';
      ctx.fillRect(0, y, KEYS - 1, ROW - 1);
      if (pc === 0 || pc === p.key.root) { ctx.fillStyle = BLACK.includes(pc) ? '#d9dbe0' : '#22252c'; ctx.fillText(pitchName(pitch), 22, y + ROW / 2); }
    }
    // En-tête des mesures
    ctx.fillStyle = '#1c1f26'; ctx.fillRect(0, 0, w, HEAD);
    ctx.fillStyle = '#9097a5';
    for (let b = Math.max(0, Math.floor(stepAt(KEYS) / spb)); xOf(b * spb) < w; b++) { const x = xOf(b * spb); if (x >= KEYS) ctx.fillText(String(b + 1), x + 4, HEAD / 2); }
  }

  const snapV = (v) => Math.round(v / view.snap) * view.snap;

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    const c = channel(), pt = pattern();
    if (!c || !pt) return;
    const key = `pr-${Date.now()}`;
    // Clavier : écoute
    if (x < KEYS && y < gridH()) return app.audition(c.id, pitchAt(y));
    // Zone de vélocité
    if (y >= gridH()) {
      const setVel = (ev) => {
        const m = local(ev);
        const s = stepAt(m.x);
        const near = notes().filter((n) => Math.abs(n.start - s) < Math.max(0.3, 6 / view.stepW) || (s >= n.start && s < n.start + Math.min(n.dur, 1)));
        if (!near.length) return;
        const vel = Math.max(0.02, Math.min(1, (canvas.clientHeight - m.y - 2) / (VEL_H - 10)));
        try { app.store.dispatch({ type: 'update_notes', channel: c.id, notes: near.map((n) => ({ id: n.id, vel })) }, { coalesce: key }); } catch { /* ignore */ }
      };
      setVel(e);
      return drag(e, setVel);
    }
    if (y < HEAD) return;
    let note = noteAt(x, y), mode = 'move';
    if (note) {
      if (xOf(note.start + note.dur) - x < 6) mode = 'resize';
    } else {
      const start = Math.max(0, Math.floor(stepAt(x) / view.snap + 1e-6) * view.snap);
      try {
        const r = app.store.dispatch({ type: 'add_notes', channel: c.id, notes: [{ pitch: pitchAt(y), start, dur: view.lastDur, vel: 0.8 }], extend: false }, { coalesce: key });
        note = notes().find((n) => n.id === r.ids[0]);
      } catch (err) { return app.error(err); }
    }
    if (!note) return;
    app.audition(c.id, note.pitch);
    const id = note.id, grab = stepAt(x) - note.start;
    let lastPitch = note.pitch;
    drag(e, (ev) => {
      const m = local(ev);
      const cur = notes().find((n) => n.id === id);
      if (!cur) return;
      try {
        if (mode === 'resize') {
          const dur = Math.max(view.snap, snapV(stepAt(m.x)) - cur.start);
          if (dur !== cur.dur) { app.store.dispatch({ type: 'update_notes', channel: c.id, notes: [{ id, dur }] }, { coalesce: key }); view.lastDur = dur; }
        } else {
          const start = Math.max(0, snapV(stepAt(m.x) - grab));
          const pitch = Math.max(0, Math.min(127, pitchAt(Math.min(m.y, gridH() - 1))));
          if (start !== cur.start || pitch !== cur.pitch) app.store.dispatch({ type: 'update_notes', channel: c.id, notes: [{ id, start, pitch }] }, { coalesce: key });
          if (pitch !== lastPitch) { lastPitch = pitch; app.audition(c.id, pitch); }
        }
      } catch { /* ignore */ }
    });
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = local(e);
    const n = noteAt(x, y);
    canvas.style.cursor = n ? (xOf(n.start + n.dur) - x < 6 ? 'ew-resize' : 'grab') : x < KEYS ? 'pointer' : 'crosshair';
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const { x, y } = local(e);
    const n = noteAt(x, y), c = channel();
    if (n && c) app.run(() => app.store.dispatch({ type: 'remove_notes', channel: c.id, ids: [n.id] }));
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const x = local(e).x, s = stepAt(x);
      view.stepW = Math.min(80, Math.max(5, view.stepW * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      view.sx = Math.max(0, s * view.stepW - (x - KEYS));
    } else {
      view.sx = Math.max(0, view.sx + (e.shiftKey ? e.deltaY : e.deltaX));
      if (!e.shiftKey) view.sy += e.deltaY;
    }
    draw();
  }, { passive: false });

  function tick() {
    const p = P(), t = app.transport;
    const show = t.playing && p.mode === 'pattern';
    const x = xOf(t.position());
    playhead.style.display = show && x >= KEYS ? 'block' : 'none';
    if (show) playhead.style.transform = `translateX(${x}px)`;
  }

  return {
    render() {
      const c = channel();
      const id = c ? c.id : null;
      if (id !== view.channel && canvas.clientHeight) { view.channel = id; focus(); }
      renderBar(); draw();
    },
    draw, tick,
  };
}
