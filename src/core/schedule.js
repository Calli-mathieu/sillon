// Calcul pur des événements à jouer dans une fenêtre de temps (en pas).

/**
 * Événements dont le début tombe dans [from, to).
 * mode 'pattern' : positions relatives au pattern courant (l'appelant gère la boucle).
 * mode 'song'    : positions absolues dans la playlist.
 * includeStarted : inclut les clips audio déjà commencés avant `from` (départ en cours de clip).
 */
export function collectEvents(p, from, to, mode, opts = {}) {
  const events = [];
  if (mode === 'pattern') {
    const pt = p.patterns.find((x) => x.id === (opts.patternId || p.currentPatternId)) || p.patterns[0];
    if (!pt) return events;
    for (const [channelId, list] of Object.entries(pt.notes)) {
      for (const n of list) {
        if (n.start >= from && n.start < to && n.start < pt.length) events.push({ type: 'note', channelId, pitch: n.pitch, vel: n.vel, step: n.start, dur: n.dur });
      }
    }
    return events.sort((a, b) => a.step - b.step);
  }

  for (const clip of p.playlist.clips) {
    const clipEnd = clip.start + clip.length;
    if (clip.start >= to || clipEnd <= from) continue;
    if (clip.type === 'audio') {
      if (clip.start >= from) events.push({ type: 'audio', clip, step: clip.start, offset: clip.offset || 0, length: clip.length });
      else if (opts.includeStarted) events.push({ type: 'audio', clip, step: from, offset: (clip.offset || 0) + (from - clip.start), length: clipEnd - from });
      continue;
    }
    const pt = p.patterns.find((x) => x.id === clip.patternId);
    if (!pt || pt.length <= 0) continue;
    const kMin = Math.max(0, Math.floor((from - clip.start) / pt.length) - 1);
    const kMax = Math.floor((Math.min(to, clipEnd) - clip.start) / pt.length);
    for (const [channelId, list] of Object.entries(pt.notes)) {
      for (const n of list) {
        if (n.start >= pt.length) continue;
        for (let k = kMin; k <= kMax; k++) {
          const abs = clip.start + k * pt.length + n.start;
          if (abs < from || abs >= to || abs >= clipEnd) continue;
          events.push({ type: 'note', channelId, pitch: n.pitch, vel: n.vel, step: abs, dur: Math.min(n.dur, clipEnd - abs) });
        }
      }
    }
  }
  return events.sort((a, b) => a.step - b.step);
}
