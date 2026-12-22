import type { WebGLRenderer } from 'three';
import { CLAY } from '../config/skin';
import { cellGenome, newLineage } from '../genome/start';
import { INTRO, PlanetScene } from '../render/planet';
import { drawPortrait } from '../render/thumbs';
import type { GameSave, Slots } from '../save/db';
import type { Diet, Lineage } from '../stages/stage';
import { el } from '../ui/dom';
import { EMBLEMS } from '../ui/emblems';
import { ICONS } from '../ui/icons';
import { canFullscreen, toggleFullscreen } from '../ui/screen';
import { INTRO_LINES, MENU as M, PATHS, STAGE_NAMES } from '../ui/strings';

export type MenuPage = 'title' | 'slots' | 'path' | 'intro';

export interface MenuHooks {
  slots(): Slots;
  play(slot: number): void;
  /** Starts a new kin in an empty slot; the game opens after the opening scene. */
  create(slot: number, lineage: Lineage): void;
  begin(): void;
  replay(slot: number): void;
  remove(slot: number): void;
  /** Seven taps on the name bring the developer button back. */
  secret(): void;
}

const CARD = 0xe4cda3;
const DIETS: readonly Diet[] = ['plant', 'meat', 'both'];

/** Title, saved games, choice of a path and the opening scene. The planet turns behind all of them. */
export class MenuApp {
  readonly root = el('main', { class: 'stage menu-screen' });
  private readonly planet: PlanetScene;
  private readonly page = el('div', { class: 'page' });
  private readonly veil = el('div', { class: 'white' });
  private readonly watcher: ResizeObserver;
  private raf = 0;
  private last = 0;
  private at: MenuPage = 'title';
  private diet: Diet = 'plant';
  private colour = 0;
  private line = -1;
  private taps = 0;

  constructor(box: HTMLElement, private readonly renderer: WebGLRenderer, private readonly hooks: MenuHooks, start: MenuPage) {
    this.planet = new PlanetScene(renderer);
    this.root.append(renderer.domElement, this.page, this.veil);
    box.className = '';
    box.replaceChildren(this.root);
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(this.root);
    this.resize();
    this.show(start);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  get state() { return { place: 'menu', page: this.at, clock: this.planet.clock, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles }; }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.watcher.disconnect();
    this.planet.dispose();
    this.root.remove();
  }

  show(page: MenuPage): void {
    this.at = page;
    this.veil.style.opacity = '0';
    if (page === 'intro') {
      this.line = -1;
      this.planet.play();
    } else this.planet.rest(page === 'title' ? 'title' : 'choice');
    this.page.className = `page at-${page}`;
    this.page.replaceChildren(...{ title: () => this.title(), slots: () => this.slots(), path: () => this.path(), intro: () => this.intro() }[page]());
  }

  /** Saves can arrive from the account after the menu has opened. */
  refresh(): void { if (this.at === 'title' || this.at === 'slots') this.show(this.at); }

  private resize(): void {
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(r.width, r.height, false);
    this.planet.resize(r.width, r.height);
  }

  private frame(now: number): void {
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    this.planet.update(dt);
    this.planet.render();
    if (this.at !== 'intro') return;
    this.veil.style.opacity = this.planet.flash.toFixed(3);
    const c = this.planet.clock, n = c < INTRO.fly ? 0 : c < INTRO.hit ? 1 : 2;
    if (n !== this.line) {
      this.line = n;
      this.page.querySelector('.line')!.replaceChildren(el('p', { text: INTRO_LINES[n]! }));
    }
    if (c > INTRO.end) this.hooks.begin();
  }

  // ---- Pages ------------------------------------------------------------------------------------

  private free(): number { return this.hooks.slots().findIndex((s) => !s); }

  private newest(): number {
    const s = this.hooks.slots();
    return s.reduce((best, q, i) => (q && (best < 0 || q.updated > s[best]!.updated) ? i : best), -1);
  }

  private button(id: string, text: string, run: () => void, cls = '', sub = ''): HTMLButtonElement {
    return el('button', { type: 'button', id, class: `big ${cls}`, onpress: run }, el('b', { text }), ...(sub ? [el('small', { text: sub })] : []));
  }

  private describe(s: GameSave): string {
    return `${s.lineage.name || M.noName}: ${STAGE_NAMES[s.stage].toLowerCase()}, ${M.generation(s.lineage.generation)}`;
  }

  private title(): HTMLElement[] {
    const last = this.newest(), save = last >= 0 ? this.hooks.slots()[last]! : null;
    const h = el('h1', { text: M.title, onclick: () => { if (++this.taps === 7) { this.taps = 0; this.hooks.secret(); } } });
    return [
      el('header', {}, h, el('p', { text: M.motto })),
      el('nav', {},
        ...(save ? [this.button('continue', M.resume, () => this.hooks.play(last), 'primary', this.describe(save))] : []),
        this.button('new-game', M.fresh, () => this.show(this.free() < 0 ? 'slots' : 'path'), save ? '' : 'primary'),
        ...(save ? [this.button('load', M.slots, () => this.show('slots'))] : [])),
      ...(canFullscreen() ? [el('button', { type: 'button', id: 'fullscreen', class: 'tool', 'aria-label': M.fullscreen, title: M.fullscreen, html: ICONS.full, onclick: () => void toggleFullscreen() })] : []),
    ];
  }

  private top(title: string, sub = ''): HTMLElement {
    return el('header', {},
      el('button', { type: 'button', id: 'back', class: 'tool', 'aria-label': M.back, html: ICONS.back, onpress: () => this.show('title') }),
      el('div', {}, el('h2', { text: title }), ...(sub ? [el('p', { text: sub })] : [])));
  }

  private slots(): HTMLElement[] {
    const list = this.hooks.slots();
    const twice = (id: string, text: string, sure: string, run: () => void) => {
      let armed = false;
      const b = el('button', { type: 'button', id, class: 'mini', text, onpress: () => {
        if (armed) return run();
        armed = true;
        b.textContent = sure;
        b.classList.add('sure');
      } });
      return b;
    };
    const cards = list.map((s, i) => s
      ? el('article', { class: 'slot' },
        el('button', { type: 'button', id: `play-${i}`, class: 'face', 'aria-label': `${M.play}: ${this.describe(s)}`, onpress: () => this.hooks.play(i) },
          drawPortrait(this.renderer, s.lineage.genome, CARD),
          el('strong', { text: s.lineage.name || M.noName }),
          el('span', { text: `${STAGE_NAMES[s.stage]}, ${M.generation(s.lineage.generation)}` }),
          el('em', { text: M.play })),
        el('div', {}, twice(`replay-${i}`, M.replay, M.replaySure, () => this.hooks.replay(i)),
          twice(`remove-${i}`, M.remove, M.removeSure, () => { this.hooks.remove(i); this.show('slots'); })))
      : el('button', { type: 'button', id: `empty-${i}`, class: 'slot empty', onpress: () => this.show('path') }, el('span', { html: ICONS.plus }), el('strong', { text: M.fresh }), el('span', { text: M.empty })));
    this.resize();
    return [this.top(M.slots, this.free() < 0 ? M.full : M.slotsHint), el('div', { class: 'row' }, ...cards)];
  }

  private path(): HTMLElement[] {
    const cards = DIETS.map((d) => el('button', { type: 'button', id: `path-${d}`, class: `way ${d}`, onpress: () => { this.diet = d; paint(); } },
      el('span', { class: 'pic', html: EMBLEMS[d] }), el('strong', { text: PATHS[d].name }), el('small', { text: PATHS[d].info })));
    const dots = CLAY.slice(0, 8).map((c, i) => el('button', { type: 'button', 'aria-label': `${M.colour} ${i + 1}`, style: `--c:#${c.toString(16).padStart(6, '0')}`, onpress: () => { this.colour = i; paint(); } }));
    const look = el('div', { class: 'look', role: 'img', 'aria-label': M.newborn });
    const paint = () => {
      cards.forEach((c, i) => c.setAttribute('aria-pressed', String(DIETS[i] === this.diet)));
      dots.forEach((c, i) => c.setAttribute('aria-pressed', String(i === this.colour)));
      look.replaceChildren(drawPortrait(this.renderer, cellGenome(this.diet, CLAY[this.colour]), CARD, 300, 208));
      this.resize();
    };
    paint();
    const name = el('input', { type: 'text', id: 'kin-name', maxlength: '18', placeholder: M.kinName, 'aria-label': M.kinName, autocomplete: 'off', enterkeyhint: 'done' });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    return [this.top(M.path), el('div', { class: 'row' }, ...cards),
      el('footer', {}, look, name, el('div', { class: 'swatches', role: 'group', 'aria-label': M.colour }, ...dots),
        this.button('begin', M.begin, () => {
          const slot = this.free();
          if (slot < 0) return this.show('slots');
          this.hooks.create(slot, newLineage(this.diet, name.value.trim(), CLAY[this.colour]));
          this.show('intro');
        }, 'primary'))];
  }

  private intro(): HTMLElement[] {
    return [el('div', { class: 'line' }), el('button', { type: 'button', id: 'skip', class: 'tool', text: M.skip, onpress: () => this.hooks.begin() })];
  }
}
