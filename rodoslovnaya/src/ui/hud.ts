import type { WebGLRenderer } from 'three';
import { el } from './dom';
import { OCEAN_TEXT as O, T } from './strings';

const AUTOSAVE = 30;

export interface HudHooks {
  frame(dt: number): void;
  resize(w: number, h: number): void;
  save(): void;
  menu(): void;
  /** Every finger counts as lifted. */
  letGo(): void;
  /** Short rules for those who ask. */
  help: readonly string[];
}

/** Parts that every playable stage shares: frame loop, pause, messages, autosave, softer picture on slow phones. */
export class Hud {
  running = false;
  paused = false;
  /** Freezes the game under a dialog of the stage itself. */
  hold = false;
  private readonly toastBox = el('div', { class: 'toast', role: 'alert' });
  private readonly rules: HTMLElement;
  private readonly veil = el('div', { class: 'veil' });
  private readonly pops = el('div', { class: 'pops' });
  private readonly speed = el('p');
  private readonly menu: HTMLElement;
  private readonly watcher: ResizeObserver;
  private toastTimer = 0;
  private raf = 0;
  private last = 0;
  private sinceSave = 0;
  private frameTime = 1 / 60;
  private slow = 0;
  private ratio = Math.min(window.devicePixelRatio || 1, 2);

  constructor(private readonly renderer: WebGLRenderer, private readonly root: HTMLElement, signal: AbortSignal, private readonly hooks: HudHooks) {
    this.menu = el('div', { class: 'menu', role: 'dialog', 'aria-label': O.menu },
      el('div', {}, el('h2', { text: O.pause }), this.speed,
        el('button', { type: 'button', id: 'resume', class: 'wide primary', text: O.resume, onpress: () => this.pause(false) }),
        el('button', { type: 'button', id: 'how', class: 'wide', text: O.how, onpress: () => this.explain(true) }),
        el('button', { type: 'button', id: 'to-menu', class: 'wide', text: T.toMenu, onpress: () => { hooks.save(); hooks.menu(); } })));
    this.rules = el('div', { class: 'wide-card' }, el('h2', { text: O.how }), el('ul', {}, ...hooks.help.map((text) => el('li', { text }))),
      el('button', { type: 'button', id: 'how-close', class: 'wide primary', text: O.gotIt, onpress: () => this.explain(false) }));
    this.menu.append(this.rules);
    this.explain(false);
    this.menu.hidden = true;
    root.append(this.veil, this.pops, this.toastBox, this.menu);
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(root);
    document.addEventListener('visibilitychange', () => {
      this.last = 0;
      if (!this.running || !document.hidden) return;
      // The player may be back only after the lesson.
      this.pause(true);
    }, { signal });
    window.addEventListener('pagehide', () => { if (this.running) hooks.save(); }, { signal });
  }

  get fps(): number { return Math.round(1 / this.frameTime); }
  get busy(): boolean { return this.toastBox.classList.contains('on'); }
  get memory() {
    const { render, memory } = this.renderer.info;
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
  }

  start(): void {
    this.root.prepend(this.renderer.domElement);
    this.running = true;
    this.hold = false;
    this.last = this.sinceSave = 0;
    this.resize();
    this.pause(false);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  sleep(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.hooks.letGo();
  }

  dispose(): void {
    this.sleep();
    clearTimeout(this.toastTimer);
    this.watcher.disconnect();
  }

  private explain(on: boolean): void {
    (this.menu.firstElementChild as HTMLElement).hidden = on;
    this.rules.hidden = !on;
  }

  pause(on: boolean): void {
    this.paused = on;
    this.explain(false);
    this.menu.hidden = !on;
    if (!on) return;
    this.speed.textContent = O.frames(this.fps);
    this.hooks.letGo();
    this.hooks.save();
  }

  resize(): void {
    const r = this.root.getBoundingClientRect();
    if (!this.running || r.width === 0 || r.height === 0) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(r.width, r.height, false);
    this.hooks.resize(r.width, r.height);
  }

  private frame(now: number): void {
    if (!this.running) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const raw = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    if (this.paused || this.hold) return;
    this.watchSpeed(raw);
    const dt = Math.min(0.05, raw);
    this.hooks.frame(dt);
    this.sinceSave += dt;
    if (this.sinceSave > AUTOSAVE && this.running) {
      this.sinceSave = 0;
      this.hooks.save();
    }
  }

  private watchSpeed(raw: number): void {
    if (raw > 0.25) return;
    this.frameTime += (raw - this.frameTime) * 0.04;
    this.slow = this.frameTime > 1 / 40 ? this.slow + raw : 0;
    if (this.slow > 2.5 && this.ratio > 1) {
      this.ratio = Math.max(1, this.ratio - 0.35);
      this.slow = 0;
      this.resize();
    }
  }

  buzz(ms: number): void { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } }

  /** Red tint while something hurts all the time. */
  tint(on: boolean): void { this.veil.classList.toggle('pressure', on); }

  flash(cls: 'hit' | 'dark'): void {
    this.veil.classList.remove(cls);
    void this.veil.offsetWidth;
    this.veil.classList.add(cls);
  }

  pop(text: string, x: number, y: number, cls = ''): void {
    const e = el('b', { text, class: cls });
    e.style.left = `${x}px`;
    e.style.top = `${y}px`;
    e.addEventListener('animationend', () => e.remove());
    // Motion can be switched off on the phone, then the number is removed by time.
    window.setTimeout(() => e.remove(), 1200);
    this.pops.append(e);
  }

  toast(text: string, ms = 2000): void {
    this.toastBox.textContent = text;
    this.toastBox.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastBox.classList.remove('on'), ms);
  }
}
