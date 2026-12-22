import { STAGES, type PlayableStage } from '../stages/stage';
import { el } from '../ui/dom';
import { ICONS } from '../ui/icons';
import { DEV, MENU, STAGE_NAMES, T } from '../ui/strings';

export type Jump = { to: 'title' | 'path' | 'intro' | 'editor' } | { to: PlayableStage; size?: number };
export type Cheat = 'dna' | 'parts' | 'finish' | 'depth' | 'meteor' | 'leader';

export interface DevHooks {
  jump(j: Jump): void;
  cheat(c: Cheat): void;
  /** Holds the game while the panel is open. */
  hold(on: boolean): void;
  hide(): void;
  readonly fps: number | null;
}

const PACES = [1, 2, 4] as const;

/** Button at the edge of every screen: jumps between the stages and helps with checks. */
export class DevPanel {
  readonly root = el('div', { class: 'dev' });
  immortal = false;
  pace = 1;
  private readonly speed = el('small');
  private readonly card = el('div', { class: 'dev-card', role: 'dialog', 'aria-label': DEV.title });
  private readonly timer: number;

  constructor(private readonly hooks: DevHooks) {
    const open = el('button', { type: 'button', id: 'dev', 'aria-label': DEV.title, onpress: () => this.toggle(this.card.hidden === true) }, el('b', { text: 'DEV' }), this.speed);
    this.card.hidden = true;
    this.root.append(open, this.card);
    this.timer = window.setInterval(() => { this.speed.textContent = hooks.fps === null ? '' : String(hooks.fps); }, 1000);
  }

  dispose(): void {
    clearInterval(this.timer);
    this.root.remove();
  }

  toggle(open: boolean): void {
    this.card.hidden = !open;
    this.hooks.hold(open);
    if (open) this.draw();
  }

  private button(id: string, text: string, run: () => void, on = false): HTMLButtonElement {
    return el('button', { type: 'button', id: `dev-${id}`, text, 'aria-pressed': String(on), onpress: run });
  }

  private go(id: string, text: string, j: Jump): HTMLButtonElement {
    return this.button(id, text, () => { this.toggle(false); this.hooks.jump(j); });
  }

  private draw(): void {
    const cheat = (c: Cheat, text: string) => this.button(c, text, () => { this.toggle(false); this.hooks.cheat(c); });
    this.card.replaceChildren(
      el('header', {}, el('strong', { text: DEV.title }), el('button', { type: 'button', id: 'dev-close', 'aria-label': T.close, html: ICONS.close, onpress: () => this.toggle(false) })),
      el('h3', { text: DEV.places }),
      el('div', {},
        this.go('title', T.toMenu, { to: 'title' }), this.go('intro', DEV.view, { to: 'intro' }), this.go('path', DEV.path, { to: 'path' }),
        ...[1, 2, 3, 4, 5].map((n) => this.go(`cell-${n}`, DEV.size(n), { to: 'cell', size: n - 1 })),
        this.go('editor', DEV.editor, { to: 'editor' }), this.go('ocean', STAGE_NAMES.ocean, { to: 'ocean' }),
        ...STAGES.slice(2).map((s) => el('button', { type: 'button', disabled: true, text: `${STAGE_NAMES[s]}: ${MENU.soon}` }))),
      el('h3', { text: DEV.cheats }),
      el('div', {},
        cheat('dna', DEV.dna), cheat('parts', DEV.parts), cheat('finish', DEV.finish), cheat('meteor', DEV.meteor), cheat('leader', DEV.leader), cheat('depth', DEV.adapt),
        this.button('immortal', DEV.heal, () => { this.immortal = !this.immortal; this.hooks.hold(true); this.draw(); }, this.immortal),
        ...PACES.map((n) => this.button(`pace-${n}`, DEV.speed(n), () => { this.pace = n; this.hooks.hold(true); this.draw(); }, this.pace === n)),
        this.button('hide', DEV.hide, () => { this.toggle(false); this.hooks.hide(); })),
    );
  }
}
