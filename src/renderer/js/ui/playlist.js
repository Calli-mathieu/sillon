// Playlist : agencement des patterns et des clips audio sur la timeline.

import { h, clear, fill, menu, prompt, fitCanvas, drag, hscroll } from '../dom.js';
import { stepsPerBar, songLength } from '../../../core/model.js';

const GUTTER = 96, RULER = 22, TRACK_H = 36;

export function mountPlaylist(el, app) {
  const view = { stepW: 6, sx: 0, sy: 0, sel: null };
  const head = h('div', { class: 'pl-head' });
  const canvas = h('canvas');
  const playhead = h('div', { class: 'playhead' });
  const wrap = h('div', { class: 'canvas-wrap' }, canvas, playhead);
  el.append(head, wrap);
  new ResizeObserver(() => draw()).observe(wrap);
  const scrollbar = hscroll(wrap,
    () => ({ pos: view.sx, view: canvas.clientWidth - GUTTER, total: (songLength(app.store.project) + 64) * view.stepW, left: GUTTER }),
    (pos) => { view.sx = pos; draw(); });

  const P = () => app.store.project;
  const xOf = (step) => GUTTER + step * view.stepW - view.sx;
  const stepAt = (x) => (x - GUTTER + view.sx) / view.stepW;
  const trackAt = (y) => Math.floor((y - RULER + view.sy) / TRACK_H);
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function clipAt(x, y) {
    if (x < GUTTER || y < RULER) return null;
    const step = stepAt(x), track = trackAt(y);
    const hits = P().playlist.clips.filter((c) => c.track === track && step >= c.start && step < c.start + c.length);
    return hits[hits.length - 1] || null;
  }

  // ----- En-tête : patterns -----

  function patternMenu(e, pt) {
    e.preventDefault();
    menu(e.clientX, e.clientY, [
      ['Renommer…', async () => { const name = await prompt('Renommer le pattern', pt.name); if (name) app.run(() => app.store.dispatch({ type: 'update_pattern', pattern: pt.id, name })); }],
      ['Dupliquer', () => app.run(() => app.store.dispatch({ type: 'duplicate_pattern', pattern: pt.id }))],
      ['Placer à la suite dans la playlist', () => app.run(() => { app.store.dispatch({ type: 'add_clip', pattern: pt.id, start: songEnd(), track: 0 }); })],
      '-',
      ['Supprimer', () => app.run(() => app.store.dispatch({ type: 'remove_pattern', pattern: pt.id }))],
    ]);
  }

  function songEnd() {
    const clips = P().playlist.clips;
    return clips.length ? songLength(P()) : 0;
  }

  function renderHead() {
    const p = P();
    fill(head, 
      h('span', { class: 'dim' }, 'Patterns'),
      p.patterns.map((pt) => h('button', {
        class: `pchip${pt.id === p.currentPatternId ? ' on' : ''}`,
        title: 'Clic : sélectionner (puis cliquez dans la playlist pour le placer) · clic droit : options',
        onclick: () => app.run(() => app.store.dispatch({ type: 'select_pattern', pattern: pt.id })),
        oncontextmenu: (e) => patternMenu(e, pt),
      }, h('i', { style: { background: pt.color } }), pt.name)),
      h('button', { class: 'btn small', title: 'Nouveau pattern', onclick: () => app.run(() => app.store.dispatch({ type: 'add_pattern' })) }, '+ Pattern'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'dim' }, 'Clic : placer · glisser : déplacer · bord droit : étirer · clic droit : supprimer'),
      h('button', { class: 'btn small', title: 'Zoom arrière', onclick: () => zoom(1 / 1.3) }, '−'),
      h('button', { class: 'btn small', title: 'Zoom avant', onclick: () => zoom(1.3) }, '+'),
    );
  }

  function zoom(f, anchorX = GUTTER) {
    const step = stepAt(anchorX);
    view.stepW = Math.min(40, Math.max(1.2, view.stepW * f));
    view.sx = Math.max(0, step * view.stepW - (anchorX - GUTTER));
    draw();
  }

  // ----- Dessin -----

  function draw() {
    const { ctx, w, h: H } = fitCanvas(canvas);
    if (!w) return;
    scrollbar.update();
    const p = P(), spb = stepsPerBar(p);
    const css = getComputedStyle(document.documentElement);
    const C = (n) => css.getPropertyValue(n).trim();
    ctx.fillStyle = C('--bg'); ctx.fillRect(0, 0, w, H);
    const rows = Math.max(p.playlist.tracks.length, 8);
    view.sy = Math.max(0, Math.min(view.sy, rows * TRACK_H - (H - RULER) + 20));

    // Pistes
    for (let i = 0; i < rows; i++) {
      const y = RULER + i * TRACK_H - view.sy;
      if (y + TRACK_H < RULER || y > H) continue;
      ctx.fillStyle = i % 2 ? '#191c22' : '#1b1e25';
      ctx.fillRect(GUTTER, y, w - GUTTER, TRACK_H);
    }
    // Grille
    const first = Math.floor(stepAt(GUTTER) / 4) * 4;
    for (let s = Math.max(0, first); xOf(s) < w; s += 4) {
      const x = Math.round(xOf(s)) + 0.5;
      const isBar = s % spb === 0;
      if (!isBar && view.stepW < 3) continue;
      ctx.strokeStyle = isBar ? '#333946' : '#242830';
      ctx.beginPath(); ctx.moveTo(x, RULER); ctx.lineTo(x, H); ctx.stroke();
    }
    // Clips
    for (const c of p.playlist.clips) {
      const x = xOf(c.start), y = RULER + c.track * TRACK_H - view.sy, cw = c.length * view.stepW;
      if (x + cw < GUTTER || x > w || y + TRACK_H < RULER || y > H) continue;
      const pt = c.type === 'pattern' ? p.patterns.find((q) => q.id === c.patternId) : null;
      const smp = c.type === 'audio' ? p.samples.find((q) => q.id === c.sampleId) : null;
      const color = pt ? pt.color : '#4cc2ff';
      ctx.save();
      ctx.beginPath(); ctx.rect(Math.max(x, GUTTER), y + 2, cw - Math.max(0, GUTTER - x) - 1, TRACK_H - 4); ctx.clip();
      ctx.globalAlpha = 0.28; ctx.fillStyle = color; ctx.fillRect(x, y + 2, cw - 1, TRACK_H - 4);
      ctx.globalAlpha = 1; ctx.fillStyle = color; ctx.fillRect(x, y + 2, cw - 1, 3);
      if (pt) drawNotes(ctx, pt, c, x, y + 14, TRACK_H - 18, color);
      if (smp) drawWave(ctx, smp, c, x, y + 14, cw, TRACK_H - 18, p);
      ctx.fillStyle = '#fff'; ctx.font = '10px -apple-system, sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText(pt ? pt.name : smp ? smp.name : '?', Math.max(x, GUTTER) + 4, y + 5);
      ctx.restore();
      if (view.sel === c.id) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(Math.max(x, GUTTER) + 0.5, y + 2.5, cw - 2, TRACK_H - 5); ctx.lineWidth = 1; }
    }
    // Zone de boucle
    if (p.loop.enabled) { ctx.fillStyle = 'rgba(95,211,141,.12)'; ctx.fillRect(xOf(p.loop.start), 0, (p.loop.end - p.loop.start) * view.stepW, RULER); }
    // Règle
    ctx.fillStyle = C('--panel'); ctx.fillRect(0, 0, w, RULER);
    ctx.fillStyle = C('--dim'); ctx.font = '10px -apple-system, sans-serif'; ctx.textBaseline = 'middle';
    const every = view.stepW * spb < 28 ? (view.stepW * spb < 10 ? 8 : 4) : 1;
    for (let b = Math.max(0, Math.floor(stepAt(GUTTER) / spb)); xOf(b * spb) < w; b++) {
      if (b % every) continue;
      const x = xOf(b * spb);
      if (x >= GUTTER - 1) ctx.fillText(String(b + 1), x + 4, RULER / 2);
    }
    // Repère de départ
    const sx = xOf(app.transport.startPos);
    if (sx >= GUTTER) { ctx.fillStyle = C('--accent'); ctx.beginPath(); ctx.moveTo(sx - 5, 0); ctx.lineTo(sx + 5, 0); ctx.lineTo(sx, 9); ctx.fill(); }
    // Noms des pistes
    ctx.fillStyle = C('--panel'); ctx.fillRect(0, RULER, GUTTER, H - RULER);
    ctx.textBaseline = 'middle'; ctx.font = '11px -apple-system, sans-serif';
    for (let i = 0; i < rows; i++) {
      const y = RULER + i * TRACK_H - view.sy;
      if (y + TRACK_H < RULER || y > H) continue;
      ctx.fillStyle = C('--dim');
      ctx.fillText((p.playlist.tracks[i] ? p.playlist.tracks[i].name : `Piste ${i + 1}`).slice(0, 14), 10, y + TRACK_H / 2);
      ctx.strokeStyle = C('--line'); ctx.beginPath(); ctx.moveTo(0, y + TRACK_H + 0.5); ctx.lineTo(w, y + TRACK_H + 0.5); ctx.stroke();
    }
    ctx.fillStyle = C('--panel'); ctx.fillRect(0, 0, GUTTER, RULER);
    ctx.strokeStyle = C('--line'); ctx.beginPath(); ctx.moveTo(GUTTER + 0.5, 0); ctx.lineTo(GUTTER + 0.5, H); ctx.moveTo(0, RULER + 0.5); ctx.lineTo(w, RULER + 0.5); ctx.stroke();
  }

  function drawNotes(ctx, pt, clip, x, y, hh, color) {
    let lo = 127, hi = 0;
    const all = Object.values(pt.notes).flat();
    if (!all.length) return;
    for (const n of all) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
    const span = Math.max(1, hi - lo);
    ctx.fillStyle = color;
    for (let k = 0; k * pt.length < clip.length; k++) {
      for (const n of all) {
        if (n.start >= pt.length) continue;
        const nx = x + (k * pt.length + n.start) * view.stepW;
        const ny = y + (1 - (n.pitch - lo) / span) * (hh - 3);
        ctx.fillRect(nx, ny, Math.max(1.5, Math.min(n.dur, 2) * view.stepW - 1), 2);
      }
    }
  }

  function drawWave(ctx, smp, clip, x, y, cw, hh, p) {
    const entry = app.samples.get(smp.id);
    if (!entry || !entry.buffer) return;
    const n = 600, peaks = entry.peaks(n);
    const secPerStep = 60 / p.bpm / 4;
    const total = entry.buffer.duration;
    ctx.fillStyle = '#9fdcff';
    const mid = y + hh / 2;
    for (let px = Math.max(0, GUTTER - x); px < cw && x + px < canvas.clientWidth; px++) {
      let t = (smp.trimStart || 0) * total + ((clip.offset || 0) + px / view.stepW) * secPerStep;
      if (smp.reverse) t = (smp.trimEnd ?? 1) * total - ((clip.offset || 0) + px / view.stepW) * secPerStep;
      const i = Math.floor((t / total) * n);
      if (i < 0 || i >= n) continue;
      const a = peaks[i * 2] * (hh / 2), b = peaks[i * 2 + 1] * (hh / 2);
      ctx.fillRect(x + px, mid - b, 1, Math.max(1, b - a));
    }
  }

  // ----- Interactions -----

  canvas.addEventListener('pointerdown', (e) => {
    const { x, y } = local(e);
    const p = P(), spb = stepsPerBar(p);
    if (e.button === 2) return;
    if (y < RULER && x >= GUTTER) {
      const set = (ev) => app.transport.setStart(Math.max(0, Math.round(stepAt(local(ev).x) / 4) * 4));
      set(e);
      drag(e, (ev) => { set(ev); draw(); });
      draw();
      return;
    }
    if (x < GUTTER) return;
    let clip = clipAt(x, y);
    let mode = 'move';
    if (clip) {
      if (xOf(clip.start + clip.length) - x < 7) mode = 'resize';
    } else {
      if (!p.patterns.length) return app.error(new Error('Créez d\'abord un pattern.'));
      const start = Math.max(0, Math.floor(stepAt(x) / spb) * spb);
      try { const r = app.store.dispatch({ type: 'add_clip', pattern: p.currentPatternId, start, track: Math.max(0, trackAt(y)) }); clip = P().playlist.clips.find((c) => c.id === r.id); } catch (err) { return app.error(err); }
    }
    view.sel = clip.id;
    const id = clip.id, grab = stepAt(x) - clip.start, key = `clip-${id}-${Date.now()}`;
    const snap = (v, ev) => (ev.altKey ? Math.round(v * 4) / 4 : Math.round(v / 4) * 4);
    drag(e, (ev) => {
      const m = local(ev);
      const cur = P().playlist.clips.find((c) => c.id === id);
      if (!cur) return;
      try {
        if (mode === 'resize') {
          const len = Math.max(ev.altKey ? 0.25 : 4, snap(stepAt(m.x), ev) - cur.start);
          if (len !== cur.length) app.store.dispatch({ type: 'update_clip', clip: id, length: len }, { coalesce: key });
        } else {
          const start = Math.max(0, snap(stepAt(m.x) - grab, ev));
          const track = Math.max(0, Math.min(63, trackAt(m.y)));
          if (start !== cur.start || track !== cur.track) app.store.dispatch({ type: 'update_clip', clip: id, start, track }, { coalesce: key });
        }
      } catch (err) { /* geste hors limites : ignoré */ }
    });
    draw();
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = local(e);
    const c = clipAt(x, y);
    canvas.style.cursor = y < RULER ? 'pointer' : c ? (xOf(c.start + c.length) - x < 7 ? 'ew-resize' : 'grab') : 'default';
  });

  canvas.addEventListener('dblclick', (e) => {
    const { x, y } = local(e);
    const c = clipAt(x, y);
    if (c && c.type === 'pattern') app.run(() => { app.store.dispatch({ type: 'select_pattern', pattern: c.patternId }); app.setTab('rack'); });
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const { x, y } = local(e);
    if (x < GUTTER && y > RULER) {
      const i = trackAt(y);
      prompt('Nom de la piste', P().playlist.tracks[i] ? P().playlist.tracks[i].name : `Piste ${i + 1}`).then((name) => { if (name) app.run(() => app.store.dispatch({ type: 'rename_playlist_track', track: i, name })); });
      return;
    }
    const c = clipAt(x, y);
    if (c) app.run(() => app.store.dispatch({ type: 'remove_clip', clip: c.id }));
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, local(e).x);
    const dx = e.shiftKey ? e.deltaY : e.deltaX;
    view.sx = Math.max(0, view.sx + dx);
    if (!e.shiftKey) view.sy = Math.max(0, view.sy + e.deltaY);
    draw();
  }, { passive: false });

  canvas.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/sample-id')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  canvas.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('text/sample-id');
    if (!id) return;
    e.preventDefault();
    const { x, y } = local(e);
    app.run(() => { app.store.dispatch({ type: 'add_clip', sample: id, start: Math.max(0, Math.round(stepAt(x) / 4) * 4), track: Math.max(0, trackAt(y)) }); });
  });

  function tick() {
    const t = app.transport;
    const show = t.playing && P().mode === 'song';
    const x = xOf(t.position());
    playhead.style.display = show && x >= GUTTER ? 'block' : 'none';
    if (show) {
      playhead.style.transform = `translateX(${x}px)`;
      // Suit la lecture quand la tête sort de l'écran.
      if (x > canvas.clientWidth - 30 && !app.dragging()) { view.sx += canvas.clientWidth - GUTTER - 80; draw(); }
      // ... et revient en arrière quand la lecture reboucle au début.
      else if (x < GUTTER && !app.dragging()) { view.sx = Math.max(0, t.position() * view.stepW - 40); draw(); }
    }
  }

  return {
    render() { renderHead(); draw(); },
    draw, tick,
    scrollToStart() { view.sx = 0; draw(); },
    deleteSelected() { if (view.sel && P().playlist.clips.some((c) => c.id === view.sel)) { app.run(() => app.store.dispatch({ type: 'remove_clip', clip: view.sel })); view.sel = null; return true; } return false; },
    /** Dépose un sample à une position écran (import par glisser-déposer depuis le Finder). */
    dropTarget(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      if (clientX < r.left + GUTTER || clientX > r.right || clientY < r.top + RULER || clientY > r.bottom) return null;
      return { start: Math.max(0, Math.round(stepAt(clientX - r.left) / 4) * 4), track: Math.max(0, trackAt(clientY - r.top)) };
    },
  };
}
