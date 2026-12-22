import { Vector3, type WebGLRenderer } from 'three';
import { steer } from '../body/drive';
import { BODY } from '../config/body';
import type { PartKind } from '../config/parts';
import { clamp } from '../core/math';
import { cloneGenome } from '../genome/genome';
import { computeStats } from '../genome/stats';
import type { Form, Genome } from '../genome/types';
import { Keys, Stick } from '../input/controls';
import { Orbit } from '../input/orbit';
import { Creature } from '../render/creature';
import { Parade } from '../render/parade';
import { Stage } from '../render/stage';
import { drawThumbs } from '../render/thumbs';
import type { EditorVisit } from '../save/db';
import type { Lineage } from '../stages/stage';
import { el, swallowClicks } from '../ui/dom';
import { ICONS } from '../ui/icons';
import { Panel, type Tab } from '../ui/panel';
import { HINTS, PART_TEXT, REFUSALS, T } from '../ui/strings';
import { EditorSession, type Outcome } from './session';

type Mode = 'edit' | 'test' | 'parade';
type Grab =
  | { kind: 'orbit'; moved: boolean }
  | { kind: 'vertebra' | 'thick'; i: number; from: Vector3; z: number; y: number; r: number }
  | { kind: 'part'; uid: number; moved: boolean };
/** A part card under the finger. */
interface Carry { kind: PartKind; pointer: number; x: number; y: number; started: boolean; uid: number | null; ghost: HTMLElement | null }

const TAP = 7;
const FINGER_LIFT = 38;
const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3();

export interface EditorStart {
  lineage: Lineage;
  /** Unfinished work from an earlier visit. */
  visit: EditorVisit | null;
  /** The fish has not been in the ocean yet. */
  first: boolean;
}

export interface EditorHooks {
  save(visit: EditorVisit): void;
  /** A new generation goes out with this body and the DNA that is left. */
  done(genome: Genome, dna: number): void;
}

let thumbs: ReturnType<typeof drawThumbs> | null = null;

/** The nest: a stage with the creature, finger gestures and the panel. */
export class EditorApp {
  private readonly canvas = el('div', { id: 'view' });
  private readonly stop = new AbortController();
  private readonly watcher: ResizeObserver;
  private raf = 0;
  private readonly dots = el('div', { class: 'dots' });
  private readonly hint = el('div', { class: 'hint', role: 'status' });
  private readonly toastBox = el('div', { class: 'toast', role: 'alert' });
  private readonly fps = el('div', { class: 'fps' });
  private readonly stick = new Stick(new Keys(this.stop.signal));
  private readonly stage: Stage;
  private readonly panel: Panel;
  private readonly orbit = new Orbit();
  private readonly box: HTMLElement;
  private readonly buttons: Record<'undo' | 'redo' | 'random' | 'night' | 'form' | 'test' | 'parade' | 'back', HTMLButtonElement>;

  private readonly session: EditorSession;
  private creature!: Creature;
  private parade: Parade | null = null;
  private mode: Mode = 'edit';
  private tab: Tab = 'body';
  private form: Form;
  private night = false;
  private readonly generation: number;
  private selected: number | null = null;
  private vertebra = 1;
  private dirty = false;
  private stale = true;
  private grab: Grab | null = null;
  private carry: Carry | null = null;
  private readonly pointers = new Map<number, { x: number; y: number; x0: number; y0: number }>();
  private pinch = 0;
  private lookHold = 0;
  private toastTimer = 0;
  private hintTimer = 0;
  private lastSave = 0;
  private changed = false;
  private last = 0;
  private frames = { n: 0, t: 0 };

  constructor(private readonly root: HTMLElement, renderer: WebGLRenderer, start: EditorStart, private readonly hooks: EditorHooks) {
    const { lineage, visit } = start;
    this.session = new EditorSession(visit?.genome ?? lineage.genome, lineage.dna, lineage.genome);
    // An old save can hold a body that is too expensive now.
    if (this.session.dna < 0) this.session = new EditorSession(lineage.genome, lineage.dna);
    this.form = visit?.form ?? 'water';
    this.generation = lineage.generation;
    root.className = '';
    thumbs ??= drawThumbs(renderer, 0xe4cda3);

    const tool = (id: string, icon: string, label: string, act: () => void, cls = '', word = '') => el('button', {
      type: 'button', id, class: `tool ${cls}`, 'aria-label': label, title: label, onpress: act,
      html: icon + (word ? `<span class="word">${word}</span>` : ''),
    });
    this.buttons = {
      undo: tool('undo', ICONS.undo, T.undo, () => this.history('undo'), 'edit-only'),
      redo: tool('redo', ICONS.redo, T.redo, () => this.history('redo'), 'edit-only'),
      random: tool('random', ICONS.random, T.random, () => this.random(), 'edit-only'),
      night: tool('night', ICONS.night, T.night, () => this.setNight(!this.night)),
      form: tool('form', ICONS.land, T.land, () => this.setForm(this.form === 'water' ? 'land' : 'water')),
      parade: tool('parade', ICONS.parade, T.parade, () => this.setMode(this.mode === 'parade' ? 'test' : 'parade'), 'away-only', T.parade),
      test: tool('test', ICONS.play, T.test, () => this.setMode('test'), 'edit-only primary', T.test),
      back: tool('back', ICONS.close, T.back, () => this.setMode('edit'), 'away-only primary', T.back),
    };
    const b = this.buttons;
    const tools = el('div', { class: 'tools' }, b.undo, b.redo, b.random, b.night, b.form, el('span', { class: 'gap' }), b.parade, b.test, b.back);
    this.stick.root.classList.add('away-only');
    this.box = el('main', { class: 'stage' }, renderer.domElement, this.canvas, this.dots);

    this.stage = new Stage(renderer);
    this.stage.setForm(this.form);
    this.panel = new Panel({
      tab: (t) => { this.tab = t; this.selected = null; this.showHint(HINTS[t]); this.stale = true; },
      cardDown: (kind, card, e) => this.cardDown(kind, card, e),
      addPart: (kind) => this.addPart(kind),
      removePart: (uid) => { this.session.remove(uid); this.selected = null; this.touch(); },
      deselect: () => { this.selected = null; this.stale = true; },
      shape: (uid, patch) => { this.session.shapePart(uid, patch); this.touch(); },
      level: (uid, level) => this.report(this.session.setLevel(uid, level)),
      vertebra: (i, patch) => { this.session.shapeVertebra(i, patch); this.touch(); },
      addVertebra: () => this.report(this.session.addVertebra(this.vertebra)),
      removeVertebra: () => this.report(this.session.removeVertebra(this.vertebra)),
      paint: (patch) => { this.session.paint(patch); this.touch(); },
      begin: () => this.session.begin(),
      commit: () => { this.session.commit(); this.touch(); },
      finish: () => this.finish(),
    }, thumbs, start.first ? T.go : T.done(this.generation + 1));
    this.box.append(this.panel.stats, tools, this.hint, this.toastBox, this.stick.root, this.fps);
    this.root.replaceChildren(this.box, this.panel.root);

    this.bindCanvas();
    this.rebuild();
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(this.box);
    this.resize();
    this.showHint(HINTS.body);
    const { signal } = this.stop;
    window.addEventListener('keydown', (e) => this.key(e), { signal });
    window.addEventListener('pointermove', (e) => this.cardMove(e), { signal });
    window.addEventListener('pointerup', (e) => this.cardUp(e, true), { signal });
    window.addEventListener('pointercancel', (e) => this.cardUp(e, false), { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.save();
      this.last = 0;
    }, { signal });
    window.addEventListener('pagehide', () => this.save(), { signal });
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.toastTimer);
    clearTimeout(this.hintTimer);
    this.stop.abort();
    this.watcher.disconnect();
    this.carry?.ghost?.remove();
    this.parade?.dispose();
    this.creature.dispose();
    this.stage.dispose();
    this.box.remove();
    this.panel.root.remove();
  }

  /** Read by the end-to-end checks. */
  get state() {
    const { genome, dna, complexity, canUndo } = this.session;
    return { place: 'editor', genome: cloneGenome(genome), dna, complexity, canUndo, mode: this.mode, form: this.form, selected: this.selected, generation: this.generation, motion: { ...this.creature.motion }, calls: this.stage.renderer.info.render.calls };
  }

  /** Screen position of a part or a vertebra, for the end-to-end checks. */
  locate(what: { part?: number; vertebra?: number }): { x: number; y: number } {
    if (what.vertebra !== undefined) this.vertebraPoint(what.vertebra, v1);
    else {
      const a = this.creature.body.anchors.get(what.part!)!;
      this.creature.toWorld(a[0]!.p, a[0]!.t, v1);
    }
    const p = this.project(v1), r = this.box.getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }

  // ---- Changes ----------------------------------------------------------------------------------

  private touch(): void { this.dirty = this.stale = this.changed = true; }

  private report(res: Outcome): void {
    if (!res.ok) this.toast(REFUSALS[res.why]);
    this.touch();
  }

  private history(dir: 'undo' | 'redo'): void {
    this.session[dir]();
    if (!this.session.part(this.selected)) this.selected = null;
    this.touch();
  }

  private random(): void {
    this.session.randomize(Math.floor(Math.random() * 2 ** 31));
    this.selected = null;
    this.touch();
  }

  private addPart(kind: PartKind): void {
    const res = this.session.add(kind);
    if (res.ok) this.selected = res.uid ?? null;
    this.report(res);
    if (res.ok) this.showHint(HINTS.part);
  }

  private finish(): void {
    this.hooks.done(cloneGenome(this.session.genome), this.session.dna);
  }

  private setForm(form: Form): void {
    this.form = form;
    this.stage.setForm(form);
    if (this.parade) this.openParade();
    this.touch();
  }

  private setNight(on: boolean): void {
    this.night = on;
    this.stage.setNight(on);
    this.stale = true;
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.root.classList.toggle('away', mode !== 'edit');
    this.stick.root.hidden = mode === 'parade';
    this.stick.release();
    this.parade?.dispose();
    this.parade = null;
    this.creature.root.visible = mode !== 'parade';
    const m = this.creature.motion;
    if (mode === 'edit') {
      Object.assign(m, { x: 0, z: 0, heading: 0, speed: 0, turn: 0 });
      Object.assign(this.orbit, { yaw: 0.95, pitch: 0.24, distance: 5.2 });
      this.dirty = true;
      this.showHint(this.selected === null ? HINTS[this.tab] : HINTS.part);
    } else if (mode === 'test') {
      Object.assign(this.orbit, { yaw: m.heading + Math.PI, pitch: 0.3, distance: 6 });
      this.showHint(HINTS.test);
    } else {
      this.openParade();
    }
    this.fps.textContent = '';
    this.stale = true;
  }

  private openParade(): void {
    this.parade?.dispose();
    this.parade = new Parade(this.stage.scene, this.form, 50);
    Object.assign(this.orbit, { pitch: 0.42, distance: 13 });
  }

  private rebuild(): void {
    const old = this.creature as Creature | undefined;
    this.creature = new Creature(this.session.genome, this.form);
    if (old) Object.assign(this.creature.motion, old.motion);
    this.creature.root.visible = this.mode !== 'parade';
    old?.dispose();
    this.stage.scene.add(this.creature.root);
    this.creature.update(0);
    this.creature.root.updateMatrixWorld(true);
  }

  // ---- Frame ------------------------------------------------------------------------------------

  private frame(now: number): void {
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const raw = this.last ? (now - this.last) / 1000 : 0.016;
    this.last = now;
    const dt = Math.min(0.05, raw);
    if (this.dirty) {
      this.dirty = false;
      this.rebuild();
    }
    const m = this.creature.motion;
    if (this.mode === 'test') {
      steer(m, this.stick.value, this.orbit.yaw + Math.PI, computeStats(this.session.genome, this.form), dt);
      const d = Math.hypot(m.x, m.z), far = 19;
      if (d > far) { m.x *= far / d; m.z *= far / d; }
      this.lookHold = Math.max(0, this.lookHold - dt);
      if (m.speed > 0.4 && this.lookHold === 0) {
        const want = Math.atan2(Math.sin(m.heading + Math.PI - this.orbit.yaw), Math.cos(m.heading + Math.PI - this.orbit.yaw));
        this.orbit.yaw += want * Math.min(1, dt * 1.1);
      }
    }
    // The body holds still while it is being shaped.
    const still = this.mode === 'edit' && (this.session.dragging || this.tab === 'body');
    if (this.mode !== 'parade') this.creature.update(still ? 0 : dt);
    else this.parade!.update(dt, this.stage.camera);

    const { stance } = this.creature.body;
    const height = this.form === 'land' ? stance.spineY[4]! * 0.85 : 0;
    if (this.mode === 'parade') {
      this.orbit.target.set(0, this.form === 'land' ? 0.3 : 0, 0);
      if (!this.pointers.size) this.orbit.yaw += dt * 0.06;
    } else {
      // Lift the creature above the stats line.
      this.orbit.target.set(m.x, height - (this.mode === 'edit' ? 0.22 : 0), m.z);
    }
    this.orbit.apply(this.stage.camera, dt, this.form === 'land' ? 0 : -1.5);
    this.stage.render(dt, this.mode === 'parade' ? { x: 0, y: 0, z: 0 } : { x: m.x, y: height, z: m.z });
    if (this.mode === 'edit') this.drawDots();
    if (this.stale) {
      this.stale = false;
      this.refresh();
    }

    if (this.mode === 'parade') {
      this.frames.n++;
      this.frames.t += raw;
      if (this.frames.t > 0.7) {
        this.fps.textContent = T.fps(Math.round(this.frames.n / this.frames.t));
        this.frames = { n: 0, t: 0 };
      }
    }
    if (this.changed && !this.session.dragging && now - this.lastSave > 2500) this.save(now);
  }

  private refresh(): void {
    const b = this.buttons, land = this.form === 'land';
    b.undo.disabled = !this.session.canUndo;
    b.redo.disabled = !this.session.canRedo;
    b.night.setAttribute('aria-pressed', String(this.night));
    b.parade.setAttribute('aria-pressed', String(this.mode === 'parade'));
    // The button shows where it leads.
    b.form.querySelector('svg')!.outerHTML = land ? ICONS.water : ICONS.land;
    b.form.title = land ? T.water : T.land;
    b.form.setAttribute('aria-label', b.form.title);
    this.panel.refresh({ session: this.session, tab: this.tab, form: this.form, selected: this.selected, vertebra: this.vertebra });
  }

  private save(now = performance.now()): void {
    this.changed = false;
    this.lastSave = now;
    this.hooks.save({ genome: cloneGenome(this.session.genome), form: this.form });
  }

  private resize(): void {
    const r = this.box.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) this.stage.resize(r.width, r.height);
  }

  private toast(text: string, ms = 1700): void {
    this.toastBox.textContent = text;
    this.toastBox.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastBox.classList.remove('on'), ms);
  }

  private showHint(text: string): void {
    this.hint.textContent = text;
    this.hint.classList.remove('gone');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.add('gone'), 5000);
  }

  // ---- Places on the screen ---------------------------------------------------------------------

  private project(p: Vector3): { x: number; y: number; behind: boolean } {
    v3.copy(p).project(this.stage.camera);
    return { x: (v3.x * 0.5 + 0.5) * this.box.clientWidth, y: (0.5 - v3.y * 0.5) * this.box.clientHeight, behind: v3.z > 1 };
  }

  private vertebraPoint(i: number, out: Vector3): Vector3 {
    const v = this.session.genome.spine[i]!;
    return this.creature.toWorld([0, v.y, v.z], this.creature.body.shape.tAtZ(v.z), out);
  }

  private thickPoint(out: Vector3): Vector3 {
    const v = this.session.genome.spine[this.vertebra]!;
    return this.creature.toWorld([0, v.y + v.r + 0.2, v.z], this.creature.body.shape.tAtZ(v.z), out);
  }

  private drawDots(): void {
    const { spine } = this.session.genome;
    this.vertebra = Math.min(this.vertebra, spine.length - 1);
    const want: { x: number; y: number; cls: string }[] = [];
    if (this.tab === 'body') {
      spine.forEach((_, i) => want.push({ ...this.project(this.vertebraPoint(i, v1)), cls: i === this.vertebra ? 'on' : '' }));
      want.push({ ...this.project(this.thickPoint(v1)), cls: 'thick' });
    } else if (this.selected !== null) {
      const a = this.creature.body.anchors.get(this.selected);
      if (a) {
        const best = a.map((q) => ({ q, d: this.creature.toWorld(q.p, q.t, v1).distanceTo(this.stage.camera.position) })).sort((x, y) => x.d - y.d)[0]!;
        want.push({ ...this.project(this.creature.toWorld(best.q.p, best.q.t, v1)), cls: 'ring' });
      }
    }
    while (this.dots.children.length < want.length) this.dots.append(el('i'));
    while (this.dots.children.length > want.length) this.dots.lastChild!.remove();
    want.forEach((w, i) => {
      const e = this.dots.children[i] as HTMLElement;
      if (e.className !== w.cls) e.className = w.cls;
      e.style.transform = `translate(${w.x.toFixed(1)}px, ${w.y.toFixed(1)}px)`;
    });
  }

  /** Place on the skin nearest to a point of the screen, so that a finger does not have to be exact. */
  private skinAt(x: number, y: number): { t: number; a: number } | null {
    const { shape } = this.creature.body;
    const cam = this.stage.camera.position;
    let best: { t: number; a: number; d: number } | null = null;
    const look = (t: number, a: number) => {
      const p = shape.point(t, a), c = shape.axis(t);
      this.creature.toWorld(p, t, v1);
      this.creature.toWorld([0, c.y, c.z], t, v2);
      // Only the side that faces the camera.
      const out = (v1.x - v2.x) * (cam.x - v1.x) + (v1.y - v2.y) * (cam.y - v1.y) + (v1.z - v2.z) * (cam.z - v1.z);
      if (out < 0) return;
      const s = this.project(v1), d = Math.hypot(s.x - x, s.y - y);
      if (!best || d < best.d) best = { t, a, d };
    };
    for (let i = 1; i < 30; i++) for (let j = 0; j < 28; j++) look(i / 30, (j / 28) * Math.PI * 2);
    if (!best) return null;
    const c: { t: number; a: number; d: number } = best;
    const { t, a } = c;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) look(clamp(t + i / 100, 0.005, 0.995), a + (j / 28) * Math.PI * 0.6);
    const found = best as { t: number; a: number; d: number };
    return found.d < 70 ? found : null;
  }

  private partAt(x: number, y: number): number | null {
    let best: number | null = null, score = Infinity;
    for (const [uid, list] of this.creature.body.anchors) for (const q of list) {
      this.creature.toWorld(q.p, q.t, v1);
      const dist = v1.distanceTo(this.stage.camera.position);
      const s = this.project(v1);
      const r = (q.r / dist) * this.box.clientHeight / (2 * Math.tan((this.stage.camera.fov * Math.PI) / 360));
      const d = Math.hypot(s.x - x, s.y - y);
      if (d > Math.max(28, r)) continue;
      const k = d / Math.max(28, r) + dist * 0.35;
      if (k < score) { score = k; best = uid; }
    }
    return best;
  }

  /** Where a screen point meets the plane in which the spine is edited. */
  private onPlane(x: number, y: number, through: Vector3, out: Vector3): Vector3 {
    const cam = this.stage.camera;
    const dir = v2.set((x / this.box.clientWidth) * 2 - 1, 1 - (y / this.box.clientHeight) * 2, 0.5).unproject(cam).sub(cam.position).normalize();
    cam.getWorldDirection(v3);
    // The middle plane of the body, or a plane facing the camera when looking along the body.
    if (Math.abs(v3.x) > 0.4) v3.set(1, 0, 0);
    const k = v1.copy(through).sub(cam.position).dot(v3) / dir.dot(v3);
    return out.copy(cam.position).addScaledVector(dir, k);
  }

  // ---- Gestures on the stage --------------------------------------------------------------------

  private bindCanvas(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const { x, y } = this.local(e);
      this.pointers.set(e.pointerId, { x, y, x0: x, y0: y });
      if (this.pointers.size === 2) {
        // A second finger always means zoom.
        this.dropGrab(false);
        this.pinch = this.spread();
        return;
      }
      if (this.pointers.size === 1) this.grab = this.pick(x, y);
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const { x, y } = this.local(e), dx = x - p.x, dy = y - p.y;
      p.x = x;
      p.y = y;
      if (this.pointers.size === 2) {
        const s = this.spread();
        if (this.pinch > 0 && s > 0) this.orbit.zoom(this.pinch / s);
        this.pinch = s;
        return;
      }
      if (this.grab && this.pointers.size === 1) this.pull(this.grab, p, dx, dy, e.pointerType);
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.pointers.delete(e.pointerId);
      if (this.grab) this.dropGrab(e.type === 'pointerup');
      if (this.pointers.size === 1) this.grab = { kind: 'orbit', moved: true };
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.orbit.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.box.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private pick(x: number, y: number): Grab {
    if (this.mode === 'edit' && this.tab === 'body') {
      const { spine } = this.session.genome;
      const near = (p: Vector3) => { const s = this.project(p); return Math.hypot(s.x - x, s.y - y); };
      let i = this.vertebra, kind: 'vertebra' | 'thick' = 'thick';
      let d = near(this.thickPoint(v1)) - 2;
      spine.forEach((_, k) => { const q = near(this.vertebraPoint(k, v1)); if (q < d) { d = q; i = k; kind = 'vertebra'; } });
      if (d < 32) {
        this.vertebra = i;
        this.stale = true;
        this.session.begin();
        const v = spine[i]!;
        const at = kind === 'thick' ? this.thickPoint(new Vector3()) : this.vertebraPoint(i, new Vector3());
        return { kind, i, from: this.onPlane(x, y, at, new Vector3()), z: v.z, y: v.y, r: v.r };
      }
    } else if (this.mode === 'edit' && this.tab !== 'paint') {
      const uid = this.partAt(x, y);
      if (uid !== null) return { kind: 'part', uid, moved: false };
    }
    return { kind: 'orbit', moved: false };
  }

  private pull(g: Grab, p: { x: number; y: number; x0: number; y0: number }, dx: number, dy: number, pointer: string): void {
    const far = Math.hypot(p.x - p.x0, p.y - p.y0) > TAP;
    if (g.kind === 'orbit') {
      g.moved ||= far;
      if (g.moved) {
        this.orbit.rotate(dx, dy);
        this.lookHold = 1.5;
      }
      return;
    }
    if (g.kind === 'part') {
      if (!g.moved && far) {
        g.moved = true;
        this.selected = g.uid;
        this.session.begin();
      }
      if (g.moved) this.dragPart(g.uid, p.x, p.y - (pointer === 'touch' ? FINGER_LIFT : 0));
      return;
    }
    const now = this.onPlane(p.x, p.y, g.from, new Vector3());
    if (g.kind === 'thick') this.session.shapeVertebra(g.i, { r: g.r + now.y - g.from.y });
    else {
      this.session.restart();
      this.session.shapeVertebra(g.i, {
        z: g.z + now.z - g.from.z,
        y: clamp(g.y + now.y - g.from.y, -BODY.maxLift, BODY.maxLift),
      });
    }
    this.touch();
  }

  private dragPart(uid: number, x: number, y: number): void {
    const at = this.skinAt(x, y);
    this.session.restart();
    if (at) this.session.shapePart(uid, at);
    else this.session.remove(uid);
    this.touch();
  }

  private dropGrab(done: boolean): void {
    const g = this.grab;
    this.grab = null;
    if (!g || g.kind === 'orbit') {
      if (g && !g.moved && done && this.selected !== null) {
        this.selected = null;
        this.stale = true;
      }
      return;
    }
    if (g.kind === 'part') {
      if (!g.moved) {
        if (done) {
          this.selected = g.uid;
          this.showHint(HINTS.part);
        }
        this.stale = true;
        return;
      }
      if (done) this.session.commit();
      else this.session.cancel();
      if (!this.session.part(g.uid)) this.selected = null;
    } else if (done) {
      this.session.centre();
      this.session.commit();
    } else this.session.cancel();
    this.touch();
  }

  // ---- Dragging a card onto the body ------------------------------------------------------------

  private cardDown(kind: PartKind, card: HTMLElement, e: PointerEvent): void {
    if (this.carry || e.button !== 0) return;
    // Touch keeps scrolling the list along its axis; pulling sideways starts the drag.
    if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId);
    this.carry = { kind, pointer: e.pointerId, x: e.clientX, y: e.clientY, started: false, uid: null, ghost: null };
  }

  private cardMove(e: PointerEvent): void {
    const c = this.carry;
    if (!c || e.pointerId !== c.pointer) return;
    if (!c.started) {
      if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < TAP + 2) return;
      const can = this.session.check(c.kind);
      if (!can.ok) {
        this.toast(REFUSALS[can.why]);
        this.carry = null;
        return;
      }
      c.started = true;
      this.selected = null;
      this.session.begin();
      const thumb = document.querySelector<HTMLCanvasElement>(`#part-${c.kind} canvas`);
      c.ghost = el('canvas', { class: 'ghost', 'aria-label': PART_TEXT[c.kind].name });
      if (thumb) {
        (c.ghost as HTMLCanvasElement).width = thumb.width;
        (c.ghost as HTMLCanvasElement).height = thumb.height;
        (c.ghost as HTMLCanvasElement).getContext('2d')!.drawImage(thumb, 0, 0);
      }
      document.body.append(c.ghost);
    }
    const lift = e.pointerType === 'touch' ? FINGER_LIFT : 0;
    c.ghost!.style.transform = `translate(${e.clientX}px, ${e.clientY - lift}px)`;
    const r = this.box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top - lift;
    const inside = x > 0 && y > 0 && x < r.width && y < r.height;
    this.session.restart();
    const at = inside ? this.skinAt(x, y) : null;
    c.uid = null;
    if (at) {
      const res = this.session.add(c.kind, at.t, at.a);
      if (res.ok) c.uid = res.uid ?? null;
    }
    c.ghost!.hidden = c.uid !== null;
    this.selected = c.uid;
    this.dirty = true;
  }

  private cardUp(e: PointerEvent, done: boolean): void {
    const c = this.carry;
    if (!c || e.pointerId !== c.pointer) return;
    this.carry = null;
    c.ghost?.remove();
    if (!c.started) return;
    // A finished drag must not count as a tap on the card.
    swallowClicks(60);
    if (done && c.uid !== null) {
      this.session.commit();
      this.selected = c.uid;
      this.showHint(HINTS.part);
    } else {
      this.session.cancel();
      this.selected = null;
    }
    this.touch();
  }

  private key(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && this.mode === 'edit') {
      e.preventDefault();
      this.history(e.shiftKey ? 'redo' : 'undo');
    } else if (e.code === 'Escape') {
      if (this.mode !== 'edit') this.setMode('edit');
      else { this.selected = null; this.stale = true; }
    } else if (e.code === 'Delete' && this.selected !== null) {
      this.session.remove(this.selected);
      this.selected = null;
      this.touch();
    }
  }
}

