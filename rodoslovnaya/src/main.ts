import './ui/style.css';
import { EditorApp } from './editor/app';
import { loadEditor } from './save/db';
import { el } from './ui/dom';
import { T } from './ui/strings';

const root = document.getElementById('app')!;

async function start(): Promise<void> {
  const save = await loadEditor();
  try {
    const app = new EditorApp(root, save);
    Object.assign(window, { rodoslovnaya: app });
  } catch (e) {
    console.error(e);
    root.replaceChildren(el('p', { class: 'fail', text: T.noWebgl }));
  }
}

void start();
