import { BODY } from '../config/body';
import { CATEGORIES, PART_LIST, PART_RULES, PARTS, type PartCategory, type PartKind } from '../config/parts';
import { CLAY, GLOWS, PATTERNS } from '../config/skin';
import type { EditorSession } from '../editor/session';
import { partPrice } from '../genome/economy';
import { computeStats, type Stats } from '../genome/stats';
import type { Form, Level, PartGene, Skin } from '../genome/types';
import { ownerOf } from '../stages/cell/species';
import { el, slider } from './dom';
import { ICONS } from './icons';
import { CATEGORY_NAMES, MODES, PART_TEXT, PATTERN_NAMES, STAT_NAMES, T } from './strings';

export type Mode = keyof typeof MODES;
const NO_TILT: ReadonlySet<PartKind> = new Set(['sail', 'gills', 'flagellum', 'voiceSac', 'shell', 'strongTail', 'lightPattern', 'healingSlime', 'chameleon']);
export const NO_SIZE: ReadonlySet<PartKind> = new Set(['chameleon']);

export interface PanelActions {
  mode(m: Mode): void;
  /** A finger went down on a part card. */
  cardDown(kind: PartKind, card: HTMLElement, e: PointerEvent): void;
  addPart(kind: PartKind): void;
  locked(kind: PartKind): void;
  /** Another category was opened. */
  stale(): void;
  removePart(uid: number): void;
  deselect(): void;
  shape(uid: number, patch: Partial<PartGene>): void;
  level(kind: PartKind, level: Level): void;
  /** Null is the whole body. */
  body(i: number | null, field: 'r' | 'flat' | 'length', value: number): void;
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

/** Leaves only the outline of a picture. The first pixel tells the colour of the background. */
function shadow(c: HTMLCanvasElement): HTMLCanvasElement {
  const x = c.getContext('2d')!, d = x.getImageData(0, 0, c.width, c.height), p = d.data, [r, g, b] = [p[0]!, p[1]!, p[2]!];
  for (let i = 0; i < p.length; i += 4) {
    const k = Math.min(1, (Math.abs(p[i]! - r) + Math.abs(p[i + 1]! - g) + Math.abs(p[i + 2]! - b)) / 40);
    // A little light is left, so that the shape can be guessed.
    const l = 0.7 + (p[i]! + p[i + 1]! + p[i + 2]!) / 1300;
    p[i] = 74 * l; p[i + 1] = 54 * l; p[i + 2] = 48 * l; p[i + 3] = 255 * k;
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** Bottom tray of the editor with the tools of the current mode, and the readouts on the left. */
export class Panel {
  readonly tray = el('section', { class: 'tray' });
  readonly modes = el('nav', { class: 'modes' });
  /** Categories of parts, a row right above the tray. */
  readonly tabs = el('nav', { class: 'cats edit-only' });
  readonly info: HTMLElement;
  private readonly cats = new Map<PartCategory, HTMLButtonElement>();
  private cat: PartCategory = 'mouth';
  private readonly modeTabs = new Map<Mode, HTMLButtonElement>();
  private readonly stats = el('dl');
  private readonly dna = el('b', { id: 'dna' });
  private readonly load = el('b', { id: 'complexity' });
  private readonly bar = el('i');
  private shown = '';
  private readonly scroll = new Map<string, number>();
  private sync: ((s: PanelState) => void)[] = [];

  constructor(private readonly act: PanelActions, private readonly thumbs: Map<PartKind, HTMLCanvasElement>) {
    for (const m of Object.keys(MODES) as Mode[]) {
      const b = el('button', { type: 'button', id: `mode-${m}`, onpress: () => act.mode(m) }, MODES[m]);
      this.modeTabs.set(m, b);
      this.modes.append(b);
    }
    for (const c of CATEGORIES) {
      const b = el('button', { type: 'button', id: `cat-${c}`, html: `${ICONS[c]}<span>${CATEGORY_NAMES[c]}</span>`, onpress: () => { this.cat = c; act.deselect(); act.stale(); } });
      this.cats.set(c, b);
      this.tabs.append(b);
    }
    this.info = el('div', { class: 'info' },
      el('div', { class: 'purse' }, this.dna, ` ${T.dna}`),
      el('div', { class: 'load' }, el('span', { text: `${T.complexity} ` }), this.load, el('em', {}, this.bar)), this.stats);
  }

  refresh(s: PanelState): void {
    for (const [m, b] of this.modeTabs) b.setAttribute('aria-pressed', String(m === s.mode));
    this.dna.textContent = String(s.session.dna);
    this.load.textContent = `${s.session.complexity}/${PART_RULES.complexityLimit}`;
    this.bar.style.width = `${(s.session.complexity / PART_RULES.complexityLimit) * 100}%`;
    const part = s.mode === 'parts' ? s.session.part(s.selected) : undefined;
    this.tabs.hidden = s.mode !== 'parts';
    for (const [c, b] of this.cats) b.setAttribute('aria-pressed', String(c === this.cat));
    // Rebuild the content only when another set of tools is needed, so that sliders survive a gesture.
    const own = [...new Set(s.session.genome.parts.map((p) => p.kind))].filter((k) => !PARTS[k].fixed);
    const key = part ? `part-${part.uid}` : s.mode === 'parts' ? `cat-${this.cat}` : s.mode === 'upgrade' ? `up-${own.join()}` : s.mode;
    if (key !== this.shown) {
      this.scroll.set(this.shown, this.tray.firstElementChild?.scrollLeft ?? 0);
      this.shown = key;
      this.sync = [];
      this.tray.replaceChildren(part ? this.inspector(part) : { body: () => this.body(s.session), paint: () => this.paint(), parts: () => this.cards(s.session), upgrade: () => this.upgrades(own) }[s.mode]());
      this.tray.firstElementChild!.scrollLeft = this.scroll.get(key) ?? 0;
    }
    for (const f of this.sync) f(s);
    this.refreshStats(s);
  }

  /** Opens the category of this part. */
  openFor(kind: PartKind): void { this.cat = PARTS[kind].category; }

  /** Tells where an unknown part can be found. */
  whereIs(kind: PartKind, cell: boolean): string {
    const s = cell ? ownerOf(kind) : undefined;
    return s ? T.lockedAt(PART_TEXT[kind].name, s.name) : T.locked(PART_TEXT[kind].name);
  }

  private picture(kind: PartKind): HTMLCanvasElement[] {
    const src = this.thumbs.get(kind);
    if (!src) return [];
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    return [c];
  }

  private cards({ rules }: EditorSession): HTMLElement {
    const strip = el('div', { class: 'strip' }), list = PART_LIST.filter((p) => p.category === this.cat && (!rules.cell || p.cell));
    // Found parts first, the mysteries after them.
    for (const { kind } of [...list].sort((a, b) => Number(rules.allowed.has(b.kind)) - Number(rules.allowed.has(a.kind)))) {
      strip.append(rules.allowed.has(kind) ? this.card(kind) : el('button', { type: 'button', class: 'card unknown', 'aria-label': `${PART_TEXT[kind].name}: ${T.notFound}`, onpress: () => this.act.locked(kind) },
        ...this.picture(kind).map(shadow), el('span', {}, el('strong', { text: PART_TEXT[kind].name }), el('em', { text: this.whereShort(kind, rules.cell) }))));
    }
    return strip;
  }

  private whereShort(kind: PartKind, cell: boolean): string {
    const s = cell ? ownerOf(kind) : undefined;
    return s ? T.ownedBy(s.name) : T.notFound;
  }

  /** One wide card for every kind of part on the body: what a level gives and what it costs. */
  private upgrades(own: PartKind[]): HTMLElement {
    const strip = el('div', { class: 'strip' });
    if (!own.length) strip.append(el('p', { class: 'empty-note', text: T.nothingToUpgrade }));
    for (const kind of PART_LIST.map((p) => p.kind).filter((k) => own.includes(k))) {
      const text = PART_TEXT[kind], pips = el('span', { class: 'pips', role: 'img' }), gains = el('span', { class: 'gains' });
      const buy = el('button', { type: 'button', id: `up-${kind}`, class: 'wide', onpress: () => act.level(kind, next) }), act = this.act;
      let next: Level = 2;
      this.sync.push((s) => {
        const level = s.session.levelOf(kind), top = level === 3, cost = top ? 0 : s.session.levelCost(kind, (level + 1) as Level);
        next = Math.min(3, level + 1) as Level;
        pips.setAttribute('aria-label', T.levelOf(level));
        pips.replaceChildren(...[1, 2, 3].map((n) => el('i', { class: n <= level ? 'on' : '' })));
        gains.replaceChildren(...text.gain.map((g) => {
          const a = g.of(PART_RULES.levelPower[level - 1]!), b = g.of(PART_RULES.levelPower[next - 1]!);
          return el('small', {}, `${g.name} `, el('b', { text: a }), ...(top ? [] : [' → ', el('b', { class: 'up', text: b })]));
        }));
        buy.disabled = top;
        buy.replaceChildren(top ? T.topLevel : T.upgrade, ...(top ? [] : [el('b', { text: `${cost} ${T.dna}` })]));
        buy.classList.toggle('primary', !top && cost <= s.session.dna);
        buy.classList.toggle('off', top || cost > s.session.dna);
      });
      strip.append(el('div', { class: 'card grow', 'data-kind': kind }, ...this.picture(kind), el('span', {}, el('strong', { text: text.name }), pips, gains), buy));
    }
    return strip;
  }

  private card(kind: PartKind): HTMLElement {
    const text = PART_TEXT[kind], price = el('em'), d = PARTS[kind];
    const card = el('button', { type: 'button', class: 'card', id: `part-${kind}`, onpress: () => this.act.addPart(kind) },
      ...this.picture(kind), el('span', {}, el('strong', { text: text.name }), el('small', { text: text.info }), price));
    card.addEventListener('pointerdown', (e) => this.act.cardDown(kind, card, e));
    this.sync.push((s) => {
      const n = s.session.genome.parts.filter((p) => p.kind === kind).length, cost = `${partPrice({ kind, level: s.session.levelOf(kind) })} ${T.dna}`;
      price.textContent = n === 0 ? cost : n < d.max ? `${n} из ${d.max}, ${T.more} ${cost}` : d.max > 1 ? T.count(n, d.max) : T.bought;
      card.classList.toggle('have', n > 0);
      card.classList.toggle('off', n < d.max && !s.session.check(kind).ok);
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
    return el('div', { class: 'tool-row' },
      el('button', { type: 'button', id: 'deselect', class: 'tool', 'aria-label': T.close, html: ICONS.back, onpress: () => act.deselect() }),
      el('div', { class: 'title' }, el('strong', { text: PART_TEXT[kind].name }), el('small', { text: PART_TEXT[kind].info })),
      knobs, el('div', { class: 'acts' },
        el('button', { type: 'button', id: 'remove-part', class: 'wide', onpress: () => act.removePart(uid) }, el('span', { html: ICONS.trash }), T.remove)));
  }

  private body({ lengths }: EditorSession): HTMLElement {
    const act = this.act, name = el('strong');
    let place: number | null = null;
    const knob = (id: string, label: string, min: number, max: number, field: 'r' | 'flat' | 'length') => {
      const s = slider(id, label, min, max, 0.3, { begin: () => act.begin(), input: (v) => act.body(place, field, v), end: () => act.commit() });
      this.sync.push((st) => s.set(field === 'length' ? st.session.length : place === null ? st.session.average(field) : st.session.genome.spine[place]![field]));
      return s.row;
    };
    this.sync.push((s) => {
      const n = s.session.genome.spine.length;
      place = s.place === null ? null : Math.min(s.place, n - 1);
      name.textContent = place === null ? T.wholeBody : T.bodyPlace(place + 1, n);
    });
    return el('div', { class: 'tool-row' }, el('div', { class: 'title' }, name, el('small', { text: T.bodyHelp })),
      el('div', { class: 'knobs' }, knob('body-size', T.size, lengths.min, lengths.max, 'length'), knob('thickness', T.thickness, BODY.minRadius, BODY.maxRadius, 'r'), knob('flat', T.flat, BODY.minFlat, BODY.maxFlat, 'flat')),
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
    const all: [keyof Stats, (v: number) => string, 1 | -1][] = [
      ['health', (v) => num(v, 0), 1],
      ['speed', (v) => num(v), 1],
      ['turn', (v) => `${num((v * 180) / Math.PI, 0)}°`, 1],
      ['bite', (v) => num(v), 1],
      ['armor', (v) => num(v), 1],
      ['view', (v) => `${num(v, 0)} м`, 1],
      ['visibility', (v) => `${num(v * 100, 0)}%`, -1],
    ];
    // The rare ones appear only when they change.
    const show = all.filter(([k, f], i) => i < 4 || f(was[k]) !== f(now[k])).slice(0, 5);
    this.stats.replaceChildren(...show.map(([k, f, good]) => {
      const a = f(was[k]), b = f(now[k]);
      const dd = el('dd', {}, ...(a === b ? [b] : [el('s', { text: a }), ' → ', b]));
      if (a !== b) dd.className = (now[k] - was[k]) * good > 0 ? 'up' : 'down';
      return el('div', { 'data-stat': k }, el('dt', { text: STAT_NAMES[k] }), dd);
    }));
  }
}
