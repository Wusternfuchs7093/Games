import './ui/style.css';
import type { WebGLRenderer } from 'three';
import { EditorApp } from './editor/app';
import { OceanApp } from './ocean/app';
import { createRenderer } from './render/renderer';
import { loadGame, newGame, saveGame, type GameSave } from './save/db';
import { el } from './ui/dom';
import { T } from './ui/strings';

const root = document.getElementById('app')!;

/** Switches between the nest and the ocean and keeps the save. */
class Game {
  private editor: EditorApp | null = null;
  private ocean: OceanApp | null = null;

  constructor(private readonly renderer: WebGLRenderer, private save: GameSave) {
    if (save.place === 'ocean') this.openOcean('return');
    else this.openEditor();
  }

  /** The screen that is open, for the end-to-end checks. */
  get app(): EditorApp | OceanApp { return (this.editor ?? this.ocean)!; }

  private store(): void {
    if (this.ocean) this.save.ocean = this.ocean.sim.serialize();
    void saveGame(this.save);
  }

  private openEditor(): void {
    const { lineage, visit, ocean } = this.save;
    this.ocean?.sleep();
    this.save.place = 'editor';
    this.editor = new EditorApp(root, this.renderer, { lineage, visit, first: ocean === null }, {
      save: (v) => { this.save.visit = v; this.store(); },
      done: (genome, dna) => {
        this.editor!.dispose();
        this.editor = null;
        this.save.visit = null;
        if (this.ocean || this.save.ocean) {
          this.ocean ??= this.makeOcean();
          this.ocean.sim.evolve(genome, dna);
          this.ocean.view.dress();
        } else Object.assign(this.save.lineage, { genome, dna });
        this.openOcean('born');
      },
    });
  }

  private makeOcean(): OceanApp {
    return new OceanApp(this.renderer, this.save.lineage, this.save.ocean, {
      nest: () => { this.openEditor(); this.store(); },
      save: () => this.store(),
      restart: () => {
        this.ocean!.dispose();
        this.ocean = null;
        this.save = newGame();
        this.openEditor();
        this.store();
      },
    });
  }

  private openOcean(how: 'born' | 'return'): void {
    this.ocean ??= this.makeOcean();
    this.save.place = 'ocean';
    root.className = '';
    root.replaceChildren(this.ocean.root);
    this.ocean.start(how);
    this.store();
  }
}

async function start(): Promise<void> {
  const save = (await loadGame()) ?? newGame();
  try {
    const game = new Game(createRenderer(), save);
    Object.defineProperty(window, 'rodoslovnaya', { get: () => game.app });
  } catch (e) {
    console.error(e);
    root.replaceChildren(el('p', { class: 'fail', text: T.noWebgl }));
  }
}

void start();
