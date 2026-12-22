import { clamp } from '../core/math';
import { el } from '../ui/dom';
import { T } from '../ui/strings';

/** Left-thumb stick plus WASD for checks on a computer. */
export class Stick {
  readonly root: HTMLElement;
  private readonly knob: HTMLElement;
  private id: number | null = null;
  private tx = 0;
  private ty = 0;
  private readonly keys = new Set<string>();

  constructor() {
    this.knob = el('i');
    this.root = el('div', { class: 'stick', role: 'application', 'aria-label': T.stick }, this.knob);
    this.root.addEventListener('pointerdown', (e) => {
      if (this.id !== null) return;
      this.id = e.pointerId;
      this.root.setPointerCapture(e.pointerId);
      this.move(e);
    });
    this.root.addEventListener('pointermove', (e) => { if (e.pointerId === this.id) this.move(e); });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.id) return;
      this.release();
    };
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.release(); });
  }

  release(): void {
    this.id = null;
    this.tx = this.ty = 0;
    this.knob.style.transform = '';
  }

  private move(e: PointerEvent): void {
    const r = this.root.getBoundingClientRect(), R = r.width * 0.36;
    let x = (e.clientX - r.left - r.width / 2) / R, y = (e.clientY - r.top - r.height / 2) / R;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    this.tx = x;
    this.ty = -y;
    this.knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
  }

  /** x to the right, y forward, length up to 1. */
  get value(): { x: number; y: number } {
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const x = this.tx + k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    const y = this.ty + k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    const l = Math.max(1, Math.hypot(x, y));
    return { x: clamp(x / l, -1, 1), y: clamp(y / l, -1, 1) };
  }
}
