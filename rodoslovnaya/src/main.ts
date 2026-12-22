import './ui/style.css';
import type { WebGLRenderer } from 'three';
import { CellApp } from './cell/app';
import { CELL } from './config/cell';
import { PART_LIST } from './config/parts';
import { OCEAN } from './config/ocean';
import { DevPanel, type Cheat, type Jump } from './dev/panel';
import { EditorApp } from './editor/app';
import { cellGenome, dietOf, FISH_PARTS, newLineage, toFish, unlock } from './genome/start';
import { MenuApp, type MenuPage } from './menu/app';
import { OceanApp } from './ocean/app';
import { createRenderer } from './render/renderer';
import { loadSlots, newGame, saveSlot, watchCloud, type GameSave, type Slots } from './save/db';
import type { Lineage, PlayableStage } from './stages/stage';
import { el } from './ui/dom';
import { device } from './ui/screen';
import { DEV, T } from './ui/strings';

const root = document.getElementById('app')!;
type Entry = 'shard' | 'egg' | 'return';

/** Owns the saves and switches between the menu, the stages and the editor. */
class Game {
  private menu: MenuApp | null = null;
  private stage: CellApp | OceanApp | null = null;
  private editor: EditorApp | null = null;
  private slot = -1;
  private dev: DevPanel | null = null;
  private readonly note = el('div', { class: 'toast', role: 'alert' });

  constructor(private readonly renderer: WebGLRenderer, private readonly slots: Slots) {
    document.body.append(this.note);
    this.openMenu('title');
    // Developer mode is on until the game is finished; it can be hidden from its own panel.
    if (device.get('dev') !== 'off') this.showDev(true);
    watchCloud(slots, (changed) => {
      if (this.menu) return this.menu.refresh();
      // The open game has gone further on another device: go on from there.
      if (changed.includes(this.slot)) { this.closeAll(); this.enter('return'); }
    });
  }

  /** The screen that is open, for the end-to-end checks. */
  get app(): MenuApp | CellApp | OceanApp | EditorApp { return (this.menu ?? this.editor ?? this.stage)!; }

  private get save(): GameSave { return this.slots[this.slot]!; }

  private store(): void {
    if (this.slot < 0 || !this.slots[this.slot]) return;
    const { save, stage } = this;
    if (stage instanceof CellApp) save.cell = stage.sim.serialize();
    else if (stage) save.ocean = stage.sim.serialize();
    void saveSlot(this.slot, save);
  }

  // ---- Screens ----------------------------------------------------------------------------------

  private closeAll(): void {
    this.menu?.dispose();
    this.editor?.dispose();
    this.stage?.dispose();
    this.menu = this.editor = this.stage = null;
  }

  private openMenu(page: MenuPage): void {
    this.closeAll();
    this.slot = -1;
    this.menu = new MenuApp(root, this.renderer, {
      slots: () => this.slots,
      play: (i) => { this.slot = i; this.enter('return'); },
      create: (i, lineage) => { this.slot = i; this.slots[i] = newGame(lineage); this.store(); },
      begin: () => { if (this.slot < 0) this.menu!.show('title'); else this.enter('shard'); },
      replay: (i) => { this.slot = i; this.restart(); },
      remove: (i) => { this.slots[i] = null; void saveSlot(i, null); },
      secret: () => { this.showDev(true); device.set('dev', 'on'); },
    }, page);
  }

  /** Opens the place where the saved game stands. */
  private enter(how: Entry): void {
    if (this.save.place === 'editor') this.openEditor();
    else this.openStage(how);
  }

  private openStage(how: Entry): void {
    const { save } = this;
    if (this.menu || (this.stage && this.stage instanceof CellApp !== (save.stage === 'cell'))) this.closeAll();
    this.editor?.dispose();
    this.editor = null;
    this.stage ??= this.makeStage();
    this.applyDev();
    save.place = 'stage';
    root.className = '';
    root.replaceChildren(this.stage.root);
    if (this.stage instanceof CellApp) this.stage.start(how);
    else this.stage.start(how === 'return' ? 'return' : 'born');
    this.store();
  }

  private makeStage(): CellApp | OceanApp {
    const { save } = this;
    const hooks = { nest: () => { this.openEditor(); this.store(); }, save: () => this.store(), menu: () => this.openMenu('title') };
    return save.stage === 'cell'
      ? new CellApp(this.renderer, save.lineage, save.cell, { ...hooks, ocean: () => this.toOcean() })
      : new OceanApp(this.renderer, save.lineage, save.ocean, hooks);
  }

  private openEditor(): void {
    const { save } = this;
    this.menu?.dispose();
    this.menu = null;
    this.stage?.sleep();
    this.editor?.dispose();
    save.place = 'editor';
    this.editor = new EditorApp(root, this.renderer, { lineage: save.lineage, visit: save.visit, cell: save.stage === 'cell', dev: this.dev !== null }, {
      save: (v) => { save.visit = v; this.store(); },
      done: (genome, dna) => {
        save.visit = null;
        save.lineage.diet = dietOf(genome) ?? save.lineage.diet;
        if (save.stage === 'cell' ? save.cell : save.ocean) {
          this.stage ??= this.makeStage();
          this.stage.sim.evolve(genome, dna);
          this.stage.view.dress();
        } else Object.assign(save.lineage, { genome, dna });
        this.openStage('egg');
      },
    });
  }

  // ---- Changes of the stage ---------------------------------------------------------------------

  /** The grown cell leaves for the ocean; the player shapes its fins first. */
  private toOcean(): void {
    const { save } = this;
    this.store();
    this.closeAll();
    save.bodies.cell = save.lineage.genome;
    save.lineage.genome = toFish(save.lineage.genome);
    save.lineage.generation++;
    unlock(save.lineage, ...FISH_PARTS);
    save.stage = 'ocean';
    save.ocean = null;
    save.visit = null;
    save.starts.ocean = structuredClone(save.lineage);
    this.openEditor();
    this.store();
  }

  /** Plays the current stage of the chosen slot from its beginning. */
  private restart(): void {
    const { save } = this, from = save.starts[save.stage];
    if (from) save.lineage = structuredClone(from);
    save[save.stage] = null;
    save.visit = null;
    save.place = save.stage === 'ocean' ? 'editor' : 'stage';
    this.enter('shard');
    this.store();
  }

  // ---- Developer panel --------------------------------------------------------------------------

  private showDev(on: boolean): void {
    if (!on) { this.dev?.dispose(); this.dev = null; this.applyDev(); return; }
    if (this.dev) return;
    const game = this;
    this.dev = new DevPanel({
      jump: (j) => this.jump(j),
      cheat: (c) => this.cheat(c),
      hold: (open) => { if (this.stage) { this.stage.hud.hold = open; this.applyDev(); } },
      hide: () => { device.set('dev', 'off'); this.showDev(false); this.say(DEV.hidden, 5000); },
      get fps() { return game.stage && !game.editor ? game.stage.hud.fps : null; },
    });
    document.body.append(this.dev.root);
  }

  private applyDev(): void {
    if (!this.stage) return;
    this.stage.sim.immortal = this.dev?.immortal ?? false;
    this.stage.pace = this.dev?.pace ?? 1;
  }

  private say(text: string, ms = 2500): void {
    this.note.textContent = text;
    this.note.classList.add('on');
    window.setTimeout(() => this.note.classList.remove('on'), ms);
  }

  /** Jumps work on the open game, else on the newest one, else on a fresh one. */
  private ensureGame(): void {
    if (this.slot >= 0) return;
    this.slot = this.slots.reduce((best, s, i) => (s && (best < 0 || s.updated > this.slots[best]!.updated) ? i : best), -1);
    if (this.slot >= 0) return;
    this.slot = 0;
    this.slots[0] = newGame(newLineage('both'));
  }

  private jump(j: Jump): void {
    this.store();
    if (j.to === 'title' || j.to === 'path' || j.to === 'intro') return this.openMenu(j.to);
    this.ensureGame();
    if (j.to === 'editor') { this.openEditor(); return this.store(); }
    this.closeAll();
    this.toStage(this.save, j.to);
    this.stage = this.makeStage();
    if (this.stage instanceof CellApp && 'size' in j && j.size !== undefined) this.stage.sim.setProgress((j.size + 0.02) / CELL.sizes);
    this.openStage('return');
  }

  private toStage(save: GameSave, to: PlayableStage): void {
    const l: Lineage = save.lineage;
    save.visit = null;
    if (save.stage === to) return;
    save.bodies[save.stage] = l.genome;
    l.genome = save.bodies[to] ?? (to === 'cell' ? cellGenome(l.diet, l.genome.skin.base) : toFish(l.genome));
    l.diet = dietOf(l.genome) ?? l.diet;
    if (to === 'ocean') unlock(l, ...FISH_PARTS);
    save.stage = to;
    save.starts[to] ??= structuredClone(l);
  }

  private cheat(c: Cheat): void {
    if (this.slot < 0) return this.say(DEV.noGame);
    const { stage, save } = this;
    if (c === 'dna') save.lineage.dna += 200;
    if (c === 'parts') unlock(save.lineage, ...PART_LIST.map((p) => p.kind));
    if (c === 'dna' || c === 'parts') {
      // The editor reads the kin only when it opens.
      if (this.editor) { save.visit = this.editor.state.genome; this.openEditor(); }
    } else if (this.editor || !stage) return this.say(DEV.noStage);
    else if (c === 'finish') {
      if (!(stage instanceof CellApp)) return this.say(DEV.noNext);
      stage.sim.setProgress(1);
      stage.finish();
    } else if (c === 'meteor' || c === 'leader') {
      if (!(stage instanceof CellApp)) return this.say(DEV.onlyCell);
      if (c === 'meteor') stage.sim.dropMeteor();
      else if (!stage.sim.callLeader(true)) return this.say(DEV.allFound);
    } else if (stage instanceof OceanApp) stage.sim.limit = OCEAN.maxDepth;
    else return this.say(DEV.onlyOcean);
    this.store();
  }
}

async function start(): Promise<void> {
  const splash = document.getElementById('splash'), bar = splash?.querySelector('i');
  // The page paints the bar between the heavy steps.
  const step = (k: number) => { if (bar) bar.style.width = `${k}%`; return new Promise<void>((ok) => { requestAnimationFrame(() => setTimeout(ok)); }); };
  try {
    await step(20);
    const slots = await loadSlots();
    await step(45);
    const renderer = createRenderer();
    await Promise.race([document.fonts.ready, new Promise((ok) => setTimeout(ok, 1500))]);
    await step(70);
    const game = new Game(renderer, slots);
    Object.defineProperty(window, 'rodoslovnaya', { get: () => game.app });
    await step(100);
    splash?.classList.add('gone');
    setTimeout(() => splash?.remove(), 500);
  } catch (e) {
    console.error(e);
    splash?.remove();
    root.replaceChildren(el('p', { class: 'fail', text: T.noWebgl }));
  }
}

void start();
