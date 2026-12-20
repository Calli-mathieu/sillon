// État du projet : toutes les modifications passent par des commandes, avec annulation.

import { applyCommand } from '../../core/commands.js';

const MAX_UNDO = 150;

export class Store {
  constructor(project) {
    this.project = project;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.group = null;
    this.rev = 0;
    this.savedRev = 0;
    this.lastKey = null;
    this.lastTime = 0;
    this.scheduled = false;
  }

  on(fn) { this.listeners.add(fn); }

  /** Signale un changement (regroupé sur une image). */
  emit() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => { this.scheduled = false; for (const fn of this.listeners) fn(); });
  }

  get dirty() { return this.rev !== this.savedRev; }

  _snapshot(key) {
    if (this.group) {
      if (!this.group.snap) this.group.snap = structuredClone(this.project);
      return;
    }
    const now = performance.now();
    if (key && key === this.lastKey && now - this.lastTime < 1200) { this.lastTime = now; return; }
    this.lastKey = key || null;
    this.lastTime = now;
    this.undoStack.push(structuredClone(this.project));
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Applique une commande. `coalesce` fusionne les annulations d'un même geste (glissement). */
  dispatch(cmd, { coalesce } = {}) {
    this._snapshot(coalesce);
    const backup = structuredClone(this.project);
    try {
      const result = applyCommand(this.project, cmd);
      this.rev++;
      if (this.group) this.group.count++;
      this.emit();
      return result;
    } catch (err) {
      this.project = backup;
      this.emit();
      throw err;
    }
  }

  /** Regroupe plusieurs commandes en une seule annulation (un tour de l'assistant). */
  begin() { this.group = { snap: null, count: 0 }; }
  end() {
    const g = this.group;
    this.group = null;
    if (g && g.snap && g.count) {
      this.undoStack.push(g.snap);
      this.redoStack = [];
      this.lastKey = null;
    }
    return g ? g.count : 0;
  }

  undo() {
    if (!this.undoStack.length || this.group) return false;
    this.redoStack.push(this.project);
    this.project = this.undoStack.pop();
    this.rev++; this.lastKey = null;
    this.emit();
    return true;
  }

  redo() {
    if (!this.redoStack.length || this.group) return false;
    this.undoStack.push(this.project);
    this.project = this.redoStack.pop();
    this.rev++; this.lastKey = null;
    this.emit();
    return true;
  }

  load(project) {
    this.project = project;
    this.undoStack = []; this.redoStack = [];
    this.rev++; this.savedRev = this.rev; this.lastKey = null;
    this.emit();
  }

  markSaved() { this.savedRev = this.rev; this.emit(); }
}
