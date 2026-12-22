import { BODY } from '../config/body';
import { PART_LIST, PART_RULES, PARTS, type PartCategory, type PartKind } from '../config/parts';
import { CLAY, GLOWS, PATTERNS } from '../config/skin';
import type { EditorSession, Outcome } from '../editor/session';
import { partPrice } from '../genome/economy';
import { computeStats, type Stats } from '../genome/stats';
import type { Form, Level, PartGene, Skin } from '../genome/types';
import { el, slider } from './dom';
import { ICONS } from './icons';
import { INSTINCTS, PART_TEXT, PATTERN_NAMES, STAT_NAMES, T, TABS } from './strings';

export type Tab = keyof typeof TABS;
const NO_TILT: ReadonlySet<PartKind> = new Set(['sail', 'gills', 'flagellum', 'voiceSac', 'shell', 'strongTail', 'lightPattern', 'healingSlime', 'chameleon']);
const NO_SIZE: ReadonlySet<PartKind> = new Set(['chameleon']);

export interface PanelActions {
  tab(t: Tab): void;
  /** A finger went down on a part card. */
  cardDown(kind: PartKind, card: HTMLElement, e: PointerEvent): void;
  addPart(kind: PartKind): void;
  removePart(uid: number): void;
  deselect(): void;
  shape(uid: number, patch: Partial<PartGene>): void;
  level(uid: number, level: Level): void;
  vertebra(i: number, patch: { r?: number; flat?: number }): void;
  addVertebra(): void;
  removeVertebra(): void;
  paint(patch: Partial<Skin>): void;
  begin(): void;
  commit(): void;
  finish(): void;
}

export interface PanelState {
  session: EditorSession;
  tab: Tab;
  form: Form;
  selected: number | null;
  vertebra: number;
  generation: number;
}

const num = (v: number, d = 1) => v.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Right side of the editor: tabs, part cards, the inspector of a chosen part, colours. */
export class Panel {
  readonly root: HTMLElement;
  readonly stats = el('dl', { class: 'stats' });
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private readonly content = el('div', { class: 'content' });
  private readonly dna = el('b', { id: 'dna' });
  private readonly load = el('b', { id: 'complexity' });
  private readonly bar = el('i');
  private readonly done: HTMLButtonElement;
  private shown = '';
  private sync: ((s: PanelState) => void)[] = [];

  constructor(private readonly act: PanelActions, private readonly thumbs: Map<PartKind, HTMLCanvasElement>) {
    this.done = el('button', { type: 'button', id: 'finish', class: 'primary', onpress: () => act.finish() });
    const strip = el('nav', { class: 'tabs' });
    for (const t of Object.keys(TABS) as Tab[]) {
      const b = el('button', { type: 'button', id: `tab-${t}`, 'aria-label': TABS[t], title: TABS[t], html: ICONS[t], onpress: () => act.tab(t) });
      this.tabs.set(t, b);
      strip.append(b);
    }
    this.root = el('aside', { class: 'panel' }, strip, el('div', { class: 'side' },
      el('header', {},
        el('div', { class: 'purse' }, el('span', { text: T.dna }), this.dna),
        el('div', { class: 'load' }, el('span', { text: T.complexity }), this.load, el('em', {}, this.bar))),
      this.content,
      el('footer', {}, this.done),
    ));
  }

  refresh(s: PanelState): void {
    for (const [t, b] of this.tabs) b.setAttribute('aria-pressed', String(t === s.tab));
    this.dna.textContent = String(s.session.dna);
    this.load.textContent = `${s.session.complexity} / ${PART_RULES.complexityLimit}`;
    this.bar.style.width = `${(s.session.complexity / PART_RULES.complexityLimit) * 100}%`;
    this.done.textContent = T.done(s.generation);
    const part = s.session.part(s.selected);
    // Rebuild the content only when another screen is needed, so that sliders survive a gesture.
    const key = part ? `part-${part.uid}` : s.tab;
    if (key !== this.shown) {
      this.shown = key;
      this.sync = [];
      this.content.replaceChildren(...(part ? this.inspector(part) : s.tab === 'body' ? this.bodyTab() : s.tab === 'paint' ? this.paintTab() : this.cards(s.tab)));
      this.content.scrollTop = 0;
      this.content.scrollLeft = 0;
    }
    for (const f of this.sync) f(s);
    this.refreshStats(s);
  }

  private cards(cat: PartCategory): HTMLElement[] {
    return [el('div', { class: 'cards' }, ...PART_LIST.filter((p) => p.category === cat).map((d) => {
      const text = PART_TEXT[d.kind];
      const thumb = this.thumbs.get(d.kind);
      const price = el('b');
      const mark = el('span', { class: 'mark' });
      const card = el('button', { type: 'button', class: 'card', id: `part-${d.kind}`, onpress: () => this.act.addPart(d.kind) },
        ...(thumb ? [thumb] : []), mark,
        el('strong', { text: text.name }), el('small', { text: text.info }),
        el('span', { class: 'price' }, price, el('span', { text: `${T.complexity.toLowerCase()} ${d.complexity}` })));
      if (d.instinct) card.dataset.instinct = d.instinct;
      card.addEventListener('pointerdown', (e) => this.act.cardDown(d.kind, card, e));
      this.sync.push((s) => {
        const n = s.session.genome.parts.filter((p) => p.kind === d.kind).length;
        const res: Outcome = s.session.check(d.kind);
        mark.textContent = n > 0 ? (d.max > 1 ? `${n} из ${d.max}` : T.bought) : '';
        price.textContent = `${partPrice({ kind: d.kind, level: 1 })} ${T.dna}`;
        card.classList.toggle('off', !res.ok);
      });
      return card;
    }))];
  }

  private inspector(part: PartGene): HTMLElement[] {
    const { uid, kind } = part, d = PARTS[kind], act = this.act;
    const out: HTMLElement[] = [];
    out.push(el('div', { class: 'title' },
      el('div', {}, el('strong', { text: PART_TEXT[kind].name }),
        el('small', { text: d.instinct ? `${INSTINCTS[d.instinct]}: ${PART_TEXT[kind].info}` : PART_TEXT[kind].info })),
      el('button', { type: 'button', id: 'deselect', 'aria-label': T.close, html: ICONS.close, onpress: () => act.deselect() })));
    const make = (id: string, label: string, min: number, max: number, field: 'size' | 'tilt' | 'width') => {
      const s = slider(id, label, min, max, part[field], {
        begin: () => act.begin(), input: (v) => act.shape(uid, { [field]: v }), end: () => act.commit(),
      });
      this.sync.push((st) => { const p = st.session.part(uid); if (p) s.set(p[field]); });
      out.push(s.row);
    };
    if (!NO_SIZE.has(kind)) make('size', T.size, PART_RULES.minSize, PART_RULES.maxSize, 'size');
    if (d.hasWidth) make('width', T.width, PART_RULES.minWidth, PART_RULES.maxWidth, 'width');
    if (!NO_TILT.has(kind)) make('tilt', T.tilt, -PART_RULES.maxTilt, PART_RULES.maxTilt, 'tilt');
    const levels = el('div', { class: 'levels', role: 'group', 'aria-label': T.level });
    for (const l of [1, 2, 3] as const) {
      const cost = el('small');
      const b = el('button', { type: 'button', id: `level-${l}`, onpress: () => act.level(uid, l) }, el('span', { text: `${T.level} ${l}` }), cost);
      levels.append(b);
      this.sync.push((st) => {
        const p = st.session.part(uid);
        if (!p) return;
        const c = st.session.levelCost(p, l);
        b.setAttribute('aria-pressed', String(p.level === l));
        cost.textContent = p.level === l ? T.bought : c > 0 ? `${c} ${T.dna}` : `вернёт ${-c}`;
        b.classList.toggle('off', p.level !== l && c > st.session.dna);
      });
    }
    out.push(levels, el('button', { type: 'button', id: 'remove-part', class: 'wide', onpress: () => act.removePart(uid) },
      el('span', { html: ICONS.trash }), T.remove));
    return out;
  }

  private bodyTab(): HTMLElement[] {
    const act = this.act;
    let i = 0;
    const thick = slider('thickness', T.thickness, BODY.minRadius, BODY.maxRadius, 0.3, {
      begin: () => act.begin(), input: (v) => act.vertebra(i, { r: v }), end: () => act.commit(),
    });
    const flat = slider('flat', T.flat, BODY.minFlat, BODY.maxFlat, 1, {
      begin: () => act.begin(), input: (v) => act.vertebra(i, { flat: v }), end: () => act.commit(),
    });
    const which = el('strong');
    const plus = el('button', { type: 'button', id: 'add-vertebra', class: 'wide', onpress: () => act.addVertebra() }, el('span', { html: ICONS.plus }), T.addVertebra);
    const minus = el('button', { type: 'button', id: 'remove-vertebra', class: 'wide', onpress: () => act.removeVertebra() }, el('span', { html: ICONS.minus }), T.removeVertebra);
    this.sync.push((s) => {
      const { spine } = s.session.genome;
      i = Math.min(s.vertebra, spine.length - 1);
      which.textContent = `Позвонок ${i + 1} из ${spine.length}`;
      thick.set(spine[i]!.r);
      flat.set(spine[i]!.flat);
      plus.classList.toggle('off', spine.length >= BODY.maxVertebrae);
      minus.classList.toggle('off', spine.length <= BODY.minVertebrae);
    });
    return [el('div', { class: 'title' }, which), thick.row, flat.row, plus, minus];
  }

  private paintTab(): HTMLElement[] {
    const act = this.act;
    const row = (field: 'base' | 'accent' | 'glow', label: string, colors: readonly number[]) => {
      const box = el('div', { class: 'swatches', role: 'group', 'aria-label': label });
      for (const c of colors) {
        const b = el('button', { type: 'button', 'aria-label': `${label} ${hex(c)}`, style: `--c:${hex(c)}`, onpress: () => act.paint({ [field]: c }) });
        this.sync.push((s) => b.setAttribute('aria-pressed', String(s.session.genome.skin[field] === c)));
        box.append(b);
      }
      return el('section', {}, el('strong', { text: label }), box);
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
    return [
      row('base', T.baseColor, CLAY),
      row('accent', T.accentColor, CLAY),
      el('section', {}, el('strong', { text: T.pattern }), patterns),
      row('glow', T.glowColor, GLOWS),
      glow.row,
    ];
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
