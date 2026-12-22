import { BODY } from '../config/body';
import { CATEGORIES, PART_LIST, PART_RULES, PARTS, type PartKind } from '../config/parts';
import { CLAY, GLOWS, PATTERNS } from '../config/skin';
import type { EditorSession } from '../editor/session';
import { partPrice } from '../genome/economy';
import { computeStats, type Stats } from '../genome/stats';
import type { Form, Level, PartGene, Skin } from '../genome/types';
import { el, slider } from './dom';
import { ICONS } from './icons';
import { CATEGORY_NAMES, INSTINCTS, MODES, PART_TEXT, PATTERN_NAMES, STAT_NAMES, T } from './strings';

export type Mode = keyof typeof MODES;
const NO_TILT: ReadonlySet<PartKind> = new Set(['sail', 'gills', 'flagellum', 'voiceSac', 'shell', 'strongTail', 'lightPattern', 'healingSlime', 'chameleon']);
const NO_SIZE: ReadonlySet<PartKind> = new Set(['chameleon']);

export interface PanelActions {
  mode(m: Mode): void;
  /** A finger went down on a part card. */
  cardDown(kind: PartKind, card: HTMLElement, e: PointerEvent): void;
  addPart(kind: PartKind): void;
  locked(): void;
  removePart(uid: number): void;
  deselect(): void;
  shape(uid: number, patch: Partial<PartGene>): void;
  level(uid: number, level: Level): void;
  /** Null is the whole body. */
  body(i: number | null, field: 'r' | 'flat', value: number): void;
  random(): void;
  paint(patch: Partial<Skin>): void;
  begin(): void;
  commit(): void;
}

export interface PanelState {
  session: EditorSession;
  mode: Mode;
  form: Form;
  selected: number | null;
  /** Chosen place of the body. */
  place: number | null;
}

const num = (v: number, d = 1) => v.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Bottom tray of the editor with the tools of the current mode, and the readouts on the left. */
export class Panel {
  readonly tray = el('section', { class: 'tray' });
  readonly modes = el('nav', { class: 'modes' });
  readonly info: HTMLElement;
  private readonly tabs = new Map<Mode, HTMLButtonElement>();
  private readonly stats = el('dl');
  private readonly dna = el('b', { id: 'dna' });
  private readonly load = el('b', { id: 'complexity' });
  private readonly bar = el('i');
  private shown = '';
  private scroll = 0;
  /** Level of the part in the inspector. */
  private level: Level = 1;
  private sync: ((s: PanelState) => void)[] = [];

  constructor(private readonly act: PanelActions, private readonly thumbs: Map<PartKind, HTMLCanvasElement>) {
    for (const m of Object.keys(MODES) as Mode[]) {
      const b = el('button', { type: 'button', id: `mode-${m}`, onpress: () => act.mode(m) }, MODES[m]);
      this.tabs.set(m, b);
      this.modes.append(b);
    }
    this.info = el('div', { class: 'info' },
      el('div', { class: 'purse' }, this.dna, ` ${T.dna}`),
      el('div', { class: 'load' }, el('span', { text: `${T.complexity} ` }), this.load, el('em', {}, this.bar)), this.stats);
  }

  refresh(s: PanelState): void {
    for (const [m, b] of this.tabs) b.setAttribute('aria-pressed', String(m === s.mode));
    this.dna.textContent = String(s.session.dna);
    this.load.textContent = `${s.session.complexity}/${PART_RULES.complexityLimit}`;
    this.bar.style.width = `${(s.session.complexity / PART_RULES.complexityLimit) * 100}%`;
    const part = s.mode === 'parts' ? s.session.part(s.selected) : undefined;
    // Rebuild the content only when another set of tools is needed, so that sliders survive a gesture.
    const key = part ? `part-${part.uid}` : s.mode;
    if (key !== this.shown) {
      if (this.shown === 'parts') this.scroll = this.tray.firstElementChild?.scrollLeft ?? 0;
      this.shown = key;
      this.sync = [];
      this.tray.replaceChildren(part ? this.inspector(part) : s.mode === 'body' ? this.body() : s.mode === 'paint' ? this.paint() : this.cards(s.session));
      if (key === 'parts') this.tray.firstElementChild!.scrollLeft = this.scroll;
    }
    for (const f of this.sync) f(s);
    this.refreshStats(s);
  }

  private cards({ rules }: EditorSession): HTMLElement {
    const strip = el('div', { class: 'strip' });
    for (const cat of CATEGORIES) {
      const list = PART_LIST.filter((p) => p.category === cat && (!rules.cell || p.cell));
      if (!list.length) continue;
      strip.append(el('h3', { text: CATEGORY_NAMES[cat] }));
      // Found parts first, the mysteries after them.
      for (const d of [...list].sort((a, b) => Number(rules.allowed.has(b.kind)) - Number(rules.allowed.has(a.kind)))) strip.append(rules.allowed.has(d.kind) ? this.card(d.kind)
        : el('button', { type: 'button', class: 'card unknown', 'aria-label': T.locked, onpress: () => this.act.locked() }, el('b', { text: '?' })));
    }
    return strip;
  }

  private card(kind: PartKind): HTMLElement {
    const text = PART_TEXT[kind], thumb = this.thumbs.get(kind), mark = el('span', { class: 'mark' }), d = PARTS[kind];
    const card = el('button', { type: 'button', class: 'card', id: `part-${kind}`, title: text.info, onpress: () => this.act.addPart(kind) },
      ...(thumb ? [thumb] : []), mark, el('strong', { text: text.name }), el('small', { text: `${partPrice({ kind, level: 1 })} ${T.dna}` }));
    card.addEventListener('pointerdown', (e) => this.act.cardDown(kind, card, e));
    this.sync.push((s) => {
      const n = s.session.genome.parts.filter((p) => p.kind === kind).length;
      mark.textContent = n > 0 ? (d.max > 1 ? `${n} из ${d.max}` : T.bought) : '';
      card.classList.toggle('off', !s.session.check(kind).ok);
    });
    return card;
  }

  private inspector(part: PartGene): HTMLElement {
    const { uid, kind } = part, d = PARTS[kind], act = this.act, knobs = el('div', { class: 'knobs' });
    const make = (label: string, min: number, max: number, field: 'size' | 'tilt' | 'width') => {
      const s = slider(field, label, min, max, part[field], {
        begin: () => act.begin(), input: (v) => act.shape(uid, { [field]: v }), end: () => act.commit(),
      });
      this.sync.push((st) => { const p = st.session.part(uid); if (p) s.set(p[field]); });
      knobs.append(s.row);
    };
    if (!NO_SIZE.has(kind)) make(T.size, PART_RULES.minSize, PART_RULES.maxSize, 'size');
    if (d.hasWidth) make(T.width, PART_RULES.minWidth, PART_RULES.maxWidth, 'width');
    if (!NO_TILT.has(kind)) make(T.tilt, -PART_RULES.maxTilt, PART_RULES.maxTilt, 'tilt');
    const up = el('button', { type: 'button', id: 'upgrade', class: 'wide', onpress: () => act.level(uid, Math.min(3, this.level + 1) as Level) });
    this.sync.push((st) => {
      const p = st.session.part(uid);
      if (!p) return;
      this.level = p.level;
      const next = Math.min(3, p.level + 1) as Level, cost = st.session.levelCost(p, next);
      up.disabled = p.level === 3;
      up.textContent = p.level === 3 ? T.topLevel : T.upgrade(next, cost);
      up.classList.toggle('off', p.level === 3 || cost > st.session.dna);
    });
    return el('div', { class: 'tool-row' },
      el('button', { type: 'button', id: 'deselect', class: 'tool', 'aria-label': T.close, html: ICONS.back, onpress: () => act.deselect() }),
      el('div', { class: 'title' }, el('strong', { text: PART_TEXT[kind].name }), el('small', { text: PART_TEXT[kind].info }),
        ...(d.instinct ? [el('small', { text: INSTINCTS[d.instinct] })] : [])),
      knobs, el('div', { class: 'acts' }, up,
        el('button', { type: 'button', id: 'remove-part', class: 'wide', onpress: () => act.removePart(uid) }, el('span', { html: ICONS.trash }), T.remove)));
  }

  private body(): HTMLElement {
    const act = this.act, name = el('strong');
    let place: number | null = null;
    const knob = (id: string, label: string, min: number, max: number, field: 'r' | 'flat') => {
      const s = slider(id, label, min, max, 0.3, { begin: () => act.begin(), input: (v) => act.body(place, field, v), end: () => act.commit() });
      this.sync.push((st) => s.set(place === null ? st.session.average(field) : st.session.genome.spine[place]![field]));
      return s.row;
    };
    this.sync.push((s) => {
      const n = s.session.genome.spine.length;
      place = s.place === null ? null : Math.min(s.place, n - 1);
      name.textContent = place === null ? T.wholeBody : T.bodyPlace(place + 1, n);
    });
    return el('div', { class: 'tool-row' }, el('div', { class: 'title' }, name, el('small', { text: T.bodyHelp })),
      el('div', { class: 'knobs' }, knob('thickness', T.thickness, BODY.minRadius, BODY.maxRadius, 'r'), knob('flat', T.flat, BODY.minFlat, BODY.maxFlat, 'flat')),
      el('div', { class: 'acts' }, el('button', { type: 'button', id: 'random', class: 'wide', onpress: () => act.random() }, el('span', { html: ICONS.random }), T.random)));
  }

  private paint(): HTMLElement {
    const act = this.act;
    const row = (field: 'base' | 'accent' | 'glow', label: string, colors: readonly number[]) => {
      const box = el('div', { class: 'swatches', role: 'group', 'aria-label': label });
      for (const c of colors) {
        const b = el('button', { type: 'button', 'aria-label': `${label} ${hex(c)}`, style: `--c:${hex(c)}`, onpress: () => act.paint({ [field]: c }) });
        this.sync.push((s) => b.setAttribute('aria-pressed', String(s.session.genome.skin[field] === c)));
        box.append(b);
      }
      return [el('h3', { text: label }), box];
    };
    const patterns = el('div', { class: 'chips', role: 'group', 'aria-label': T.pattern });
    for (const p of PATTERNS) {
      const b = el('button', { type: 'button', id: `pattern-${p}`, text: PATTERN_NAMES[p], onpress: () => act.paint({ pattern: p }) });
      this.sync.push((s) => b.setAttribute('aria-pressed', String(s.session.genome.skin.pattern === p)));
      patterns.append(b);
    }
    const glow = slider('glow-power', T.glowPower, 0, 1, 0.5, {
      begin: () => act.begin(), input: (v) => act.paint({ glowPower: v }), end: () => act.commit(),
    });
    this.sync.push((s) => glow.set(s.session.genome.skin.glowPower));
    return el('div', { class: 'strip' }, ...row('base', T.baseColor, CLAY), ...row('accent', T.accentColor, CLAY),
      el('h3', { text: T.pattern }), patterns, ...row('glow', T.glowColor, GLOWS), glow.row);
  }

  private refreshStats(s: PanelState): void {
    const was = computeStats(s.session.baseline, s.form), now = computeStats(s.session.genome, s.form);
    const show: [keyof Stats, (v: number) => string, 1 | -1][] = [
      ['health', (v) => num(v, 0), 1],
      ['speed', (v) => num(v), 1],
      ['turn', (v) => `${num((v * 180) / Math.PI, 0)}°`, 1],
      ['bite', (v) => num(v), 1],
      ['armor', (v) => num(v), 1],
      ['view', (v) => `${num(v, 0)} м`, 1],
      ['visibility', (v) => `${num(v * 100, 0)}%`, -1],
    ];
    this.stats.replaceChildren(...show.map(([k, f, good]) => {
      const a = f(was[k]), b = f(now[k]);
      const dd = el('dd', {}, ...(a === b ? [b] : [el('s', { text: a }), ' → ', b]));
      if (a !== b) dd.className = (now[k] - was[k]) * good > 0 ? 'up' : 'down';
      return el('div', { 'data-stat': k }, el('dt', { text: STAT_NAMES[k] }), dd);
    }));
  }
}
