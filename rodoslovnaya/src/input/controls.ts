import { clamp } from '../core/math';
import { el } from '../ui/dom';
import { T } from '../ui/strings';

/** Keys held on a computer keyboard. */
export class Keys {
  private readonly held = new Set<string>();

  constructor(signal: AbortSignal, press?: (code: string) => void) {
    window.addEventListener('keydown', (e) => {
      if (!e.repeat) press?.(e.code);
      this.held.add(e.code);
    }, { signal });
    window.addEventListener('keyup', (e) => this.held.delete(e.code), { signal });
    window.addEventListener('blur', () => this.held.clear(), { signal });
  }

  axis(plus: string[], minus: string[]): number {
    const on = (l: string[]) => (l.some((c) => this.held.has(c)) ? 1 : 0);
    return on(plus) - on(minus);
  }
}

/** Follows one finger on an element. The control returns to rest when the finger is lifted. */
abstract class Grip {
  abstract readonly root: HTMLElement;
  private id: number | null = null;

  protected bind(): void {
    const r = this.root;
    r.addEventListener('pointerdown', (e) => {
      if (this.id !== null) return;
      this.id = e.pointerId;
      r.setPointerCapture(e.pointerId);
      this.move(e, r.getBoundingClientRect());
    });
    r.addEventListener('pointermove', (e) => { if (e.pointerId === this.id) this.move(e, r.getBoundingClientRect()); });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      r.addEventListener(name, (e) => { if (e.pointerId === this.id) this.release(); });
    }
    r.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  release(): void {
    this.id = null;
    this.rest();
  }

  protected abstract move(e: PointerEvent, r: DOMRect): void;
  protected abstract rest(): void;
}

/** Left-thumb stick plus WASD for checks on a computer. */
export class Stick extends Grip {
  readonly root: HTMLElement;
  private readonly knob = el('i');
  private x = 0;
  private y = 0;

  constructor(private readonly keys: Keys) {
    super();
    this.root = el('div', { class: 'stick', role: 'application', 'aria-label': T.stick }, this.knob);
    this.bind();
  }

  protected rest(): void {
    this.x = this.y = 0;
    this.knob.style.transform = '';
  }

  protected move(e: PointerEvent, r: DOMRect): void {
    const R = r.width * 0.36;
    let x = (e.clientX - r.left - r.width / 2) / R, y = (e.clientY - r.top - r.height / 2) / R;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    this.x = x;
    this.y = -y;
    this.knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
  }

  /** x to the right, y forward, length up to 1. */
  get value(): { x: number; y: number } {
    const x = this.x + this.keys.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    const y = this.y + this.keys.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    const l = Math.max(1, Math.hypot(x, y));
    return { x: clamp(x / l, -1, 1), y: clamp(y / l, -1, 1) };
  }
}

/** Vertical slider for rising and diving; springs back to the middle. */
export class Lift extends Grip {
  readonly root: HTMLElement;
  private readonly knob = el('i');
  private v = 0;

  constructor(private readonly keys: Keys) {
    super();
    this.root = el('div', { class: 'lift', role: 'application', 'aria-label': T.lift }, this.knob);
    this.bind();
  }

  protected rest(): void {
    this.v = 0;
    this.knob.style.transform = '';
  }

  protected move(e: PointerEvent, r: DOMRect): void {
    const R = (r.height - 56) / 2;
    const y = clamp((e.clientY - r.top - r.height / 2) / R, -1, 1);
    // A little calm zone in the middle.
    this.v = Math.abs(y) < 0.1 ? 0 : -(y - Math.sign(y) * 0.1) / 0.9;
    this.knob.style.transform = `translateY(${y * R}px)`;
  }

  /** 1 is up, -1 is down. */
  get value(): number {
    return clamp(this.v + this.keys.axis(['KeyE', 'Space'], ['KeyQ', 'KeyC']), -1, 1);
  }
}
