import type { WebGLRenderer } from 'three';
import { CELL } from '../config/cell';
import { clamp } from '../core/math';
import { Keys } from '../input/controls';
import { CellView } from '../render/cell/view';
import { CellSim, type CellEvent, type CellSave } from '../stages/cell/sim';
import { STAGES, type Lineage } from '../stages/stage';
import { el } from '../ui/dom';
import { ICONS } from '../ui/icons';
import { Hud } from '../ui/hud';
import { CELL_TEXT as C, MENU, OCEAN_TEXT as O, PART_TEXT, STAGE_NAMES, T } from '../ui/strings';

export interface CellHooks {
  /** The pair has met: the editor opens. */
  nest(): void;
  save(): void;
  menu(): void;
  /** The stage is over. */
  ocean(): void;
}

/** Screen of the cell stage. */
export class CellApp {
  readonly sim = new CellSim();
  readonly view: CellView;
  readonly root: HTMLElement;
  readonly hud: Hud;
  /** Speed of time, for the developer panel. */
  pace = 1;
  private readonly stop = new AbortController();
  private readonly keys: Keys;
  private readonly touch = el('div', { class: 'touch' });
  private readonly health = el('i');
  private readonly stamina = el('i');
  private readonly dna = el('b', { id: 'cell-dna' });
  private readonly fill = el('i');
  private readonly growth: HTMLElement;
  private readonly mark = el('div', { class: 'mark-part', html: ICONS.dna });
  private readonly rock = el('div', { class: 'mark-foe' }, '!');
  /** The only hint: it goes away with the first touch. */
  private readonly lesson = el('div', { class: 'lesson', text: C.move });
  private readonly bars: { stamina: HTMLElement; dash: HTMLButtonElement; zap: HTMLButtonElement };
  private readonly foe = el('div', { class: 'mark-foe' }, '!');
  private readonly love = el('div', { class: 'mark-love', html: ICONS.heart });
  private readonly mateButton: HTMLButtonElement;
  private readonly goButton: HTMLButtonElement;
  private readonly grown: HTMLElement;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private lead: number | null = null;
  private leaving = 0;
  private slowHud = 0;

  constructor(renderer: WebGLRenderer, lineage: Lineage, saved: CellSave | null, private readonly hooks: CellHooks) {
    this.sim.init(lineage, saved ?? undefined);
    this.view = new CellView(renderer, this.sim);
    const { signal } = this.stop;
    this.keys = new Keys(signal, (code) => {
      if (!this.hud.running) return;
      if (code === 'Space' || code === 'ShiftLeft') this.sim.input.dash = true;
      if (code === 'KeyE') this.sim.input.zap = true;
      if (code === 'Escape') this.hud.pause(!this.hud.paused);
    });
    const act = (id: 'dash' | 'zap', label: string) => {
      const b = el('button', { type: 'button', id, class: 'act', 'aria-label': label, html: ICONS[id] });
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.sim.input[id] = true; });
      return b;
    };
    this.bars = {
      dash: act('dash', C.dash), zap: act('zap', C.zap),
      stamina: el('div', { class: 'bar stamina', role: 'img', 'aria-label': O.stamina, html: ICONS.dash }, el('em', {}, this.stamina)),
    };
    this.mateButton = el('button', { type: 'button', id: 'mate', class: 'tool', html: `${ICONS.heart}<span>${C.mate}</span>`, onpress: () => this.call() });
    this.goButton = el('button', { type: 'button', id: 'to-ocean', class: 'tool primary', text: C.go, onpress: () => this.finish() });
    const pause = el('button', { type: 'button', id: 'menu', class: 'tool', 'aria-label': O.menu, html: ICONS.menu, onpress: () => this.hud.pause(true) });
    this.growth = el('div', { class: 'growth', role: 'img', 'aria-label': C.grow }, el('em', {}, this.fill),
      ...Array.from({ length: CELL.sizes }, (_, i) => el('span', { style: `left:${((i + 1) / CELL.sizes) * 100}%; --k:${0.6 + i * 0.13}` })));
    this.grown = el('div', { class: 'menu', role: 'dialog', 'aria-label': C.grownTitle });
    this.grown.hidden = true;

    this.root = el('main', { class: 'stage play cell' }, this.touch, this.mark, this.rock, this.foe, this.love,
      el('div', { class: 'bars' },
        el('div', { class: 'bar health', role: 'img', 'aria-label': O.health, html: ICONS.heart }, el('em', {}, this.health)),
        this.bars.stamina,
        el('div', { class: 'dna' }, this.dna, ` ${T.dna}`)),
      el('div', { class: 'corner' }, this.goButton, this.mateButton, pause), this.growth, this.lesson, this.bars.zap, this.bars.dash);
    this.lesson.hidden = true;
    this.hud = new Hud(renderer, this.root, signal, {
      frame: (dt) => this.step(dt), resize: (w, h) => this.view.resize(w, h), save: hooks.save, menu: hooks.menu, letGo: () => this.letGo(), help: C.help,
    });
    this.readouts();
    this.root.append(this.grown);
    this.bind();
  }

  get state() {
    const s = this.sim;
    return {
      place: 'cell', player: { ...s.player }, health: s.health, stamina: s.stamina, dna: s.lineage.dna, generation: s.lineage.generation, progress: s.progress, size: s.size,
      unlocked: [...s.lineage.unlocked], paused: this.hud.paused, cells: s.cells.length, meal: s.meal !== null, shards: s.shards.map((q) => ({ x: q.x, z: q.z, part: q.part })), leaders: s.cells.filter((c) => c.leader).length, charge: s.charge, hatching: this.view.hatching, ...this.hud.memory,
    };
  }

  start(kind: 'shard' | 'egg' | 'return'): void {
    this.leaving = 0;
    this.grown.hidden = true;
    this.hud.start();
    if (kind !== 'return') this.view.born(kind === 'shard');
    this.lesson.hidden = kind !== 'shard';
    this.readouts();
  }

  sleep(): void { this.hud.sleep(); }

  dispose(): void {
    this.hud.dispose();
    this.stop.abort();
    this.view.dispose();
    this.sim.dispose();
    this.root.remove();
  }

  private letGo(): void {
    this.fingers.clear();
    this.lead = null;
    this.sim.input.to = null;
  }

  private call(): void {
    if (this.sim.mate) return;
    this.sim.callMate();
    this.mateButton.classList.remove('fresh');
  }

  /** Card with the result of the stage. */
  finish(): void {
    const { deeds, generation } = this.sim.lineage, g = C.grownStats;
    this.letGo();
    this.hud.hold = true;
    this.grown.replaceChildren(el('div', { class: 'wide-card' }, el('h2', { text: C.grownTitle }), el('p', { text: C.grownText }),
      el('ol', { class: 'steps' }, ...STAGES.map((s, i) => el('li', { class: i === 0 ? 'done' : i === 1 ? 'next' : '' }, STAGE_NAMES[s], ...(i > 1 ? [el('small', { text: MENU.soon })] : [])))),
      el('dl', { class: 'sum' }, ...([[g.generation, generation], [g.plants, deeds.plants], [g.meat, deeds.meat], [g.wins, deeds.wins]] as const).map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: String(v) })))),
      el('div', { class: 'two' },
        el('button', { type: 'button', id: 'stay', class: 'wide', text: C.stay, onpress: () => { this.grown.hidden = true; this.hud.hold = false; } }),
        el('button', { type: 'button', id: 'go', class: 'wide primary', text: C.go, onpress: () => this.hooks.ocean() }))));
    this.grown.hidden = false;
  }

  // ---- Frame ------------------------------------------------------------------------------------

  private step(dt: number): void {
    const { sim, view } = this, i = sim.input, calm = view.hatching || this.leaving > 0;
    const finger = this.lead === null ? null : this.fingers.get(this.lead);
    i.to = finger && !calm ? view.pick(finger.x, finger.y) : null;
    i.move = calm ? { x: 0, y: 0 } : { x: this.keys.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']), y: this.keys.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) };
    if (calm) i.dash = i.zap = false;
    for (let left = Math.min(0.3, dt * this.pace); left > 1e-4 && !view.hatching; left -= 0.05) {
      sim.update(Math.min(0.05, left));
      for (const e of sim.events.splice(0)) this.on(e);
    }
    view.update(dt);
    view.render();
    this.slowHud -= dt;
    if (this.slowHud < 0) { this.slowHud = 0.1; this.readouts(); }
    this.marks();
    if (this.leaving > 0) {
      this.leaving -= dt;
      if (this.leaving <= 0) { sim.mate = null; this.hooks.nest(); }
    }
  }

  private on(e: CellEvent): void {
    this.view.on(e);
    const { hud } = this;
    switch (e.kind) {
      case 'eat': { const p = this.view.project(e.x, e.z); hud.pop(`+${e.dna}`, p.x, p.y); break; }
      case 'refuse': hud.toast(C.refuse[e.food], 1800); break;
      case 'hit': {
        if (e.by === 'venom') break;
        const p = this.view.project(e.x, e.z);
        hud.pop(e.crit ? `${C.crit} ${Math.round(e.damage)}` : String(Math.round(e.damage)), p.x, p.y, e.crit ? 'crit' : e.combo ? 'combo' : 'blow');
        hud.buzz(e.crit ? 35 : 15);
        break;
      }
      case 'block': { const p = this.view.project(e.x, e.z); hud.pop(C.block, p.x, p.y, 'blow'); break; }
      case 'part':
        hud.toast(C.found(PART_TEXT[e.part].name), 3000);
        hud.buzz(40);
        this.mateButton.classList.add('fresh');
        this.hooks.save();
        break;
      case 'grow': if (e.size > 0) hud.toast(C.bigger, 1800); hud.buzz(60); break;
      case 'grown': hud.toast(C.goHint, 3000); break;
      case 'latched': hud.toast(C.leech, 2600); break;
      case 'meteor': hud.toast(C.meteor, 2200); break;
      case 'impact': hud.buzz(120); break;
      case 'hurt': if (e.how !== 'drain') { hud.flash('hit'); hud.buzz(60); } break;
      case 'met':
        this.leaving = 1.4;
        hud.toast(C.mateMet, 1600);
        break;
      case 'death':
        this.view.born(false);
        hud.flash('dark');
        hud.toast(C.death, 2600);
        break;
      default: break;
    }
  }

  private readouts(): void {
    const s = this.sim;
    this.health.style.width = `${clamp(s.health / s.stats.health, 0, 1) * 100}%`;
    const { jet, electro } = s.arms;
    this.bars.stamina.hidden = this.bars.dash.hidden = !jet;
    this.bars.zap.hidden = !electro;
    this.bars.zap.style.setProperty('--full', String(s.charge));
    this.bars.zap.classList.toggle('ready', s.charge >= 1);
    this.bars.dash.classList.toggle('ready', s.stamina >= s.dashCost);
    this.stamina.style.width = `${(s.stamina / CELL.stamina) * 100}%`;
    this.stamina.parentElement!.classList.toggle('low', s.stamina < s.dashCost);
    this.dna.textContent = String(s.lineage.dna);
    this.fill.style.width = `${s.progress * 100}%`;
    [...this.growth.querySelectorAll('span')].forEach((q, i) => q.classList.toggle('on', s.progress * CELL.sizes >= i + 1 - 1e-6));
    this.goButton.hidden = s.progress < 1;
    this.mateButton.disabled = s.mate !== null;
  }

  private marks(): void {
    const s = this.sim, W = this.root.clientWidth, H = this.root.clientHeight;
    const put = (e: HTMLElement, at: { x: number; z: number } | undefined | null, always: boolean) => {
      e.hidden = !at;
      if (!at) return;
      const p = this.view.project(at.x, at.z), x = clamp(p.x, 34, W - 34), y = clamp(p.y, 74, H - 46), out = x !== p.x || y !== p.y;
      e.hidden = !out && !always;
      e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    put(this.mark, s.shards[0], false);
    put(this.rock, s.meteor, false);
    put(this.foe, s.cells.find((c) => c.mood === 'windup' || c.mood === 'lunge') ?? s.cells.find((c) => c.mood === 'stalk'), false);
    put(this.love, s.mate ? { x: s.mate.x, z: s.mate.z - s.scale * 1.1 } : null, true);
  }

  // ---- Fingers ----------------------------------------------------------------------------------

  private bind(): void {
    const t = this.touch;
    const at = (e: PointerEvent) => { const r = this.root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    t.addEventListener('pointerdown', (e) => {
      t.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, at(e));
      this.lesson.hidden = true;
      // The first finger leads, the second one gives a dash if the body has a jet.
      if (this.lead === null) this.lead = e.pointerId;
      else if (this.sim.arms.jet) this.sim.input.dash = true;
    });
    t.addEventListener('pointermove', (e) => { if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, at(e)); });
    const up = (e: PointerEvent) => {
      this.fingers.delete(e.pointerId);
      if (this.lead === e.pointerId) this.lead = null;
    };
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', up);
    t.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
