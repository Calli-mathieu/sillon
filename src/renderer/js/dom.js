// Petits utilitaires d'interface : création d'éléments, curseurs, menus, modales.

export const ui = { dragging: false };

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) { el.replaceChildren(); return el; }

const toPos = (v, min, max, log) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)) * 1000;
const fromPos = (x, min, max, log) => (log ? min * Math.pow(max / min, x / 1000) : min + (x / 1000) * (max - min));

/** Curseur. onInput est appelé en continu pendant le glissement. */
export function slider({ value, min, max, step = 0.01, log = false, onInput, title, cls, reset }) {
  const el = h('input', { type: 'range', min: 0, max: 1000, step: 1, class: cls, title });
  el.value = toPos(Math.min(max, Math.max(min, value)), min, max, log);
  const read = () => {
    let v = fromPos(Number(el.value), min, max, log);
    v = Math.round(v / step) * step;
    return Math.min(max, Math.max(min, Number(v.toFixed(6))));
  };
  el.addEventListener('pointerdown', () => { ui.dragging = true; });
  el.addEventListener('input', () => onInput(read()));
  el.addEventListener('dblclick', () => { if (reset !== undefined) { el.value = toPos(reset, min, max, log); onInput(reset); } });
  return el;
}

export function fmt(v, step) {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  if (step >= 1) return String(Math.round(v));
  if (step >= 0.1) return v.toFixed(1);
  return v < 0.1 && step < 0.01 ? v.toFixed(3) : v.toFixed(2);
}

/** Ligne "libellé — curseur — valeur". range = [min, max, pas, 'log'?] */
export function paramRow(label, value, range, onInput) {
  const out = h('output', {}, fmt(value, range[2]));
  return h('div', { class: 'param' },
    h('label', { title: label }, label),
    slider({ value, min: range[0], max: range[1], step: range[2], log: range[3] === 'log', onInput: (v) => { out.textContent = fmt(v, range[2]); onInput(v); } }),
    out);
}

export function select(options, value, onChange, props = {}) {
  const el = h('select', { ...props, onchange: () => onChange(el.value) },
    options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(value) }, label)));
  return el;
}

let openMenu = null;
export function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }

/** Menu contextuel. items : [libellé, action] | '-' | { label } */
export function menu(x, y, items) {
  closeMenu();
  const el = h('div', { class: 'menu' }, items.filter(Boolean).map((it) => {
    if (it === '-') return h('hr');
    if (!Array.isArray(it)) return h('div', { class: 'mlabel' }, it.label);
    return h('button', { onclick: () => { closeMenu(); it[1](); } }, it[0]);
  }));
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 6))}px`;
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 6))}px`;
  openMenu = el;
  return el;
}
addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);

export function modal(build) {
  const close = () => overlay.remove();
  const box = h('div', { class: 'modal' });
  const overlay = h('div', { class: 'overlay', onpointerdown: (e) => { if (e.target === overlay) close(); } }, box);
  build(box, close);
  document.body.append(overlay);
  const first = box.querySelector('input, textarea, select');
  if (first) first.focus();
  return close;
}

export function prompt(title, value = '') {
  return new Promise((resolve) => {
    modal((box, close) => {
      const input = h('input', { type: 'text', value });
      const done = (v) => { close(); resolve(v); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim() || null); if (e.key === 'Escape') done(null); });
      box.append(h('h3', {}, title), input, h('div', { class: 'foot' },
        h('button', { class: 'btn', onclick: () => done(null) }, 'Annuler'),
        h('button', { class: 'btn primary', onclick: () => done(input.value.trim() || null) }, 'OK')));
      setTimeout(() => input.select());
    });
  });
}

export function toast(text, isError = false) {
  const el = h('div', { class: `toast${isError ? ' err' : ''}` }, text);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), isError ? 7000 : 3500);
}

/** Prépare un canvas à la bonne densité de pixels ; retourne { ctx, w, h }. */
export function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, hh = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: hh };
}

/** Suit un glissement à la souris jusqu'au relâchement. */
export function drag(e, onMove, onEnd) {
  ui.dragging = true;
  const move = (ev) => onMove(ev);
  const up = (ev) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    if (onEnd) onEnd(ev);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}

/** Remplace le contenu d'un élément (accepte tableaux imbriqués et valeurs vides). */
export function fill(el, ...children) {
  el.replaceChildren();
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * Barre de défilement horizontale posée en bas d'une zone de dessin.
 * get() retourne { pos, view, total, left } en pixels ; set(pos) applique la position.
 */
export function hscroll(wrap, get, set) {
  const thumb = h('div', { class: 'hthumb' });
  const bar = h('div', { class: 'hscroll', title: 'Glisser pour faire défiler · double-clic : retour au début' }, thumb);
  wrap.append(bar);
  const geom = () => {
    const g = get();
    const track = bar.clientWidth;
    const total = Math.max(g.total, g.pos + g.view, 1);
    const size = Math.max(30, (g.view / total) * track);
    return { g, track, total, size, max: Math.max(1, total - g.view) };
  };
  function update() {
    const { g, track, size, max } = geom();
    bar.style.left = `${g.left}px`;
    thumb.style.width = `${size}px`;
    thumb.style.transform = `translateX(${Math.min(1, g.pos / max) * (track - size)}px)`;
  }
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const { g, track, size, max } = geom();
    const r = bar.getBoundingClientRect();
    const onThumb = e.target === thumb;
    const grab = onThumb ? e.clientX - thumb.getBoundingClientRect().left : size / 2;
    const move = (ev) => { set(Math.max(0, Math.min(max, ((ev.clientX - r.left - grab) / Math.max(1, track - size)) * max))); update(); };
    if (!onThumb) move(e);
    drag(e, move);
  });
  bar.addEventListener('dblclick', () => { set(0); update(); });
  return { update };
}
