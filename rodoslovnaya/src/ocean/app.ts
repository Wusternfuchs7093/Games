import { Vector3, type WebGLRenderer } from 'three';
import { OCEAN, PRESSURE, SWIMMER } from '../config/ocean';
import { clamp } from '../core/math';
import { Keys, Lift, Stick } from '../input/controls';
import { OceanView } from '../render/ocean/view';
import type { OceanSave } from '../stages/ocean/sim';
import { OceanSim, type OceanEvent } from '../stages/ocean/sim';
import type { Lineage } from '../stages/stage';
import { el } from '../ui/dom';
import { ICONS } from '../ui/icons';
import { LAYERS, OCEAN_TEXT as O, T } from '../ui/strings';

export interface OceanHooks {
  /** The player opens the editor at the nest. */
  nest(): void;
  save(): void;
  restart(): void;
}

const AUTOSAVE = 30;
const v = new Vector3();

/** Screen of the ocean stage: fingers, readouts and the frame loop. */
export class OceanApp {
  readonly sim = new OceanSim();
  readonly view: OceanView;
  readonly root: HTMLElement;
  private readonly stop = new AbortController();
  private readonly keys: Keys;
  private readonly stick: Stick;
  private readonly lift: Lift;
  private readonly touch = el('div', { class: 'touch' });
  private readonly health = el('i');
  private readonly stamina = el('i');
  private readonly dna = el('b', { id: 'ocean-dna' });
  private readonly depth = el('b', { id: 'depth' });
  private readonly layer = el('span');
  private readonly adapt = el('span', { class: 'adapt' }, el('i'));
  private readonly toastBox = el('div', { class: 'toast', role: 'alert' });
  private readonly hintBox = el('div', { class: 'hint', role: 'status' });
  private readonly veil = el('div', { class: 'veil' });
  private readonly pops = el('div', { class: 'pops' });
  private readonly ring = el('i', { class: 'aim' });
  private readonly nestMark = el('div', { class: 'mark-nest' }, el('i'), el('span'));
  private readonly foeMark = el('div', { class: 'mark-foe' }, '!');
  private readonly nestButton: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly speed = el('p');
  private readonly pointers = new Map<number, { x: number; y: number; far: number }>();
  private last = 0;
  private raf = 0;
  private running = false;
  private paused = false;
  private sinceSave = 0;
  private toastTimer = 0;
  private hintTimer = 0;
  private hud = 0;
  private hints: string[] = [];
  /** Seconds between frames, averaged. */
  private frameTime = 1 / 60;
  private slow = 0;
  private ratio = Math.min(window.devicePixelRatio || 1, 2);

  constructor(private readonly renderer: WebGLRenderer, lineage: Lineage, saved: OceanSave | null, private readonly hooks: OceanHooks) {
    this.sim.init(lineage, saved ?? undefined);
    this.view = new OceanView(renderer, this.sim);
    const { signal } = this.stop;
    this.keys = new Keys(signal, (code) => {
      if (!this.running) return;
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.sim.input.dash = true;
      if (code === 'KeyF') this.sim.input.bite = true;
      if (code === 'Escape') this.pause(!this.paused);
      if (code === 'Enter' && this.sim.atNest) this.enter();
    });
    this.stick = new Stick(this.keys);
    this.lift = new Lift(this.keys);

    // These act at once, when the finger touches them.
    const act = (id: string, icon: string, label: string, run: () => void) => {
      const b = el('button', { type: 'button', id, class: 'act', 'aria-label': label, html: icon });
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); run(); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    const bite = act('bite', ICONS.mouth, O.bite, () => { this.sim.input.bite = true; });
    const dash = act('dash', ICONS.dash, O.dash, () => { this.sim.input.dash = true; });
    this.nestButton = el('button', { type: 'button', id: 'nest', class: 'tool primary', html: `${ICONS.egg}<span>${O.nest}</span>`, onpress: () => this.enter() });
    const menuButton = el('button', { type: 'button', id: 'menu', class: 'tool', 'aria-label': O.menu, html: ICONS.menu, onpress: () => this.pause(true) });

    let sure = false;
    const again = el('button', {
      type: 'button', id: 'restart', class: 'wide', text: O.restart,
      onpress: () => {
        if (sure) this.hooks.restart();
        sure = true;
        again.textContent = O.restartSure;
      },
    });
    this.menu = el('div', { class: 'menu', role: 'dialog', 'aria-label': O.menu },
      el('div', {}, el('h2', { text: O.pause }), this.speed,
        el('button', { type: 'button', id: 'resume', class: 'wide primary', text: O.resume, onpress: () => { sure = false; again.textContent = O.restart; this.pause(false); } }), again));
    this.menu.hidden = true;

    this.root = el('main', { class: 'stage ocean' }, this.touch, this.veil, this.pops, this.ring, this.nestMark, this.foeMark,
      el('div', { class: 'bars' },
        el('div', { class: 'bar health', role: 'img', 'aria-label': O.health, html: ICONS.heart }, el('em', {}, this.health)),
        el('div', { class: 'bar stamina', role: 'img', 'aria-label': O.stamina, html: ICONS.dash }, el('em', {}, this.stamina)),
        el('div', { class: 'dna' }, this.dna, ` ${T.dna}`)),
      el('div', { class: 'gauge' }, this.depth, this.layer, this.adapt),
      el('div', { class: 'corner' }, this.nestButton, menuButton),
      this.stick.root, this.lift.root, bite, dash, this.hintBox, this.toastBox, this.menu);
    this.bindTouch();
    new ResizeObserver(() => this.resize()).observe(this.root);
    document.addEventListener('visibilitychange', () => {
      this.last = 0;
      if (document.hidden && this.running) this.hooks.save();
    }, { signal });
    window.addEventListener('pagehide', () => { if (this.running) this.hooks.save(); }, { signal });
  }

  /** Read by the end-to-end checks. */
  get state() {
    const s = this.sim, c = this.view.camera.position;
    return {
      place: 'ocean', player: { ...s.player }, camera: { x: c.x, y: c.y, z: c.z, yaw: this.view.follow.yaw }, health: s.health, stamina: s.stamina, limit: s.limit,
      dna: s.lineage.dna, generation: s.lineage.generation, atNest: s.atNest, paused: this.paused, predator: s.predator.state,
      calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures,
    };
  }

  // ---- Life of the screen -----------------------------------------------------------------------

  start(kind: 'born' | 'return'): void {
    this.root.prepend(this.renderer.domElement);
    this.running = true;
    this.last = 0;
    this.sinceSave = 0;
    this.resize();
    if (kind === 'born') this.view.born();
    this.pause(false);
    this.hints = this.sim.lineage.generation <= 2 && kind === 'born' ? [...O.hints] : [];
    this.nextHint();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** The screen sleeps while the editor is open. */
  sleep(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.hintTimer);
    this.letGo();
  }

  dispose(): void {
    this.sleep();
    this.stop.abort();
    this.view.dispose();
    this.sim.dispose();
    this.root.remove();
  }

  private letGo(): void {
    this.stick.release();
    this.lift.release();
    this.pointers.clear();
  }

  private pause(on: boolean): void {
    this.paused = on;
    this.menu.hidden = !on;
    if (on) {
      this.speed.textContent = O.frames(Math.round(1 / this.frameTime));
      this.letGo();
      this.hooks.save();
    }
  }

  private enter(): void {
    if (this.sim.atNest) this.hooks.nest();
  }

  private resize(): void {
    const r = this.root.getBoundingClientRect();
    if (!this.running || r.width === 0 || r.height === 0) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(r.width, r.height, false);
    this.view.resize(r.width, r.height);
  }

  /** A slow phone gets a softer picture instead of jerky motion. */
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

  private frame(now: number): void {
    if (!this.running) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const raw = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    if (this.paused) return;
    this.watchSpeed(raw);
    const dt = Math.min(0.05, raw), { sim, view } = this, i = sim.input;
    // The fish cannot leave before the egg opens.
    i.move = view.hatching ? { x: 0, y: 0 } : this.stick.value;
    i.lift = view.hatching ? 0 : this.lift.value;
    i.heading = view.follow.heading;
    i.pitch = view.follow.pitch;
    sim.update(dt);
    for (const e of sim.events.splice(0)) this.on(e);
    view.update(dt);
    view.render();
    this.hud -= dt;
    if (this.hud < 0) {
      this.hud = 0.1;
      this.readouts();
    }
    this.marks();
    this.sinceSave += dt;
    if (this.sinceSave > AUTOSAVE) {
      this.sinceSave = 0;
      this.hooks.save();
    }
  }

  // ---- Events and readouts ----------------------------------------------------------------------

  private on(e: OceanEvent): void {
    this.view.on(e);
    const buzz = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } };
    switch (e.kind) {
      case 'eat': this.pop(`+${e.dna}`, e); break;
      case 'hurt':
        this.flash('hit');
        buzz(70);
        break;
      case 'warn': buzz(25); break;
      case 'noticed': this.toast(O.noticed); break;
      case 'escaped': this.toast(O.escaped); break;
      case 'beaten': this.toast(O.beaten); break;
      case 'adapted': this.toast(O.adapted(this.sim.limit), 3600); break;
      case 'death':
        this.view.born();
        this.flash('dark');
        this.toast(O.death, 3200);
        break;
      default: break;
    }
  }

  private flash(cls: string): void {
    this.veil.classList.remove(cls);
    void this.veil.offsetWidth;
    this.veil.classList.add(cls);
  }

  private pop(text: string, at: { x: number; y: number; z: number }): void {
    const p = this.project(at.x, at.y + 0.4, at.z);
    if (p.behind) return;
    const e = el('b', { text });
    e.style.left = `${p.x}px`;
    e.style.top = `${p.y}px`;
    e.addEventListener('animationend', () => e.remove());
    // Motion can be switched off on the phone, then the number is removed by time.
    window.setTimeout(() => e.remove(), 1200);
    this.pops.append(e);
  }

  private readouts(): void {
    const s = this.sim, d = s.depth;
    this.health.style.width = `${clamp(s.health / s.stats.health, 0, 1) * 100}%`;
    this.stamina.style.width = `${(s.stamina / SWIMMER.stamina) * 100}%`;
    this.stamina.parentElement!.classList.toggle('low', s.stamina < SWIMMER.dashCost);
    this.dna.textContent = String(s.lineage.dna);
    this.depth.textContent = O.depth(Math.round(d), s.limit);
    const over = d > s.limit, near = d > s.limit - PRESSURE.band && s.limit < OCEAN.maxDepth;
    this.layer.textContent = over ? O.pressure : near && s.adaptation < 1 ? O.adapting : near ? O.adaptReady : LAYERS[OCEAN.layers[s.layer]!.id];
    (this.adapt.firstChild as HTMLElement).style.width = `${s.adaptation * 100}%`;
    this.adapt.hidden = s.adaptation === 0 || s.limit >= OCEAN.maxDepth;
    this.depth.parentElement!.classList.toggle('over', over);
    this.veil.classList.toggle('pressure', over);
    this.nestButton.hidden = !s.atNest;
  }

  private marks(): void {
    const s = this.sim, W = this.root.clientWidth, H = this.root.clientHeight;
    // Markers of far things stay inside the part of the screen that is free of controls.
    const place = (e: HTMLElement, x: number, y: number, z: number) => {
      const p = this.project(x, y, z);
      let { x: sx, y: sy } = p;
      if (p.behind) { sx = W - sx; sy = H; }
      const cx = clamp(sx, 176, W - 196), cy = clamp(sy, 84, H - 84);
      e.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
    };
    const far = s.nestDistance;
    this.nestMark.hidden = far < 14;
    if (far >= 14) {
      place(this.nestMark, OCEAN.nest.x, -12, OCEAN.nest.z);
      this.nestMark.lastElementChild!.textContent = O.metres(Math.round(far));
    }
    const q = s.predator, danger = s.hunted || q.state === 'alert';
    this.foeMark.hidden = !danger;
    if (danger) {
      place(this.foeMark, q.x, q.y + 2.6, q.z);
      this.foeMark.className = `mark-foe ${q.state === 'warn' || q.state === 'strike' ? 'now' : q.state === 'alert' ? 'look' : ''}`;
    }
    const t = s.target, show = t && (t.kind === 'predator' || t.food.kind !== 'berry');
    this.ring.hidden = !show;
    if (show) {
      const o = t.kind === 'predator' ? s.predator : t.food;
      const p = this.project(o.x, o.y, o.z);
      this.ring.hidden = p.behind;
      this.ring.classList.toggle('foe', t.kind === 'predator');
      this.ring.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
  }

  private project(x: number, y: number, z: number): { x: number; y: number; behind: boolean } {
    v.set(x, y, z).project(this.view.camera);
    return { x: (v.x * 0.5 + 0.5) * this.root.clientWidth, y: (0.5 - v.y * 0.5) * this.root.clientHeight, behind: v.z > 1 };
  }

  private toast(text: string, ms = 2000): void {
    this.toastBox.textContent = text;
    this.toastBox.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastBox.classList.remove('on'), ms);
  }

  private nextHint(): void {
    clearTimeout(this.hintTimer);
    const text = this.hints.shift();
    this.hintBox.classList.toggle('gone', !text);
    if (!text) return;
    this.hintBox.textContent = text;
    this.hintTimer = window.setTimeout(() => this.nextHint(), 6000);
  }

  // ---- Camera and choice of a target ------------------------------------------------------------

  private bindTouch(): void {
    const t = this.touch;
    t.addEventListener('pointerdown', (e) => {
      t.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0 });
    });
    t.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      p.far += Math.hypot(dx, dy);
      if (p.far > 6) this.view.follow.rotate(dx, dy);
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && p.far <= 6 && e.type === 'pointerup') this.pick(e);
    };
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', up);
    t.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private pick(e: PointerEvent): void {
    const r = this.root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, s = this.sim;
    const away = (o: { x: number; y: number; z: number }) => {
      const p = this.project(o.x, o.y, o.z);
      return p.behind ? 1e9 : Math.hypot(p.x - x, p.y - y);
    };
    if (away(s.predator) < 70) return s.pick({ kind: 'predator' });
    let best = 40, found = null;
    for (const f of s.food) {
      const d = away(f);
      if (d < best) { best = d; found = f; }
    }
    s.pick(found ? { kind: 'food', food: found } : null);
  }
}
