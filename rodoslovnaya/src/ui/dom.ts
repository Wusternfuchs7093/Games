type Props = Partial<Record<string, string | number | boolean | ((e: Event) => void)>>;

let quietUntil = 0;

/** Clicks that follow a handled touch would land on whatever has appeared under the finger. */
export const swallowClicks = (ms = 450): void => { quietUntil = performance.now() + ms; };
window.addEventListener('click', (e) => {
  // Keyboard clicks have no count and always pass.
  if (e.detail > 0 && performance.now() < quietUntil) {
    e.stopPropagation();
    e.preventDefault();
  }
}, { capture: true });

/**
 * Button press that acts when the finger is lifted. Browsers sometimes drop the click of a quick tap
 * right after a drag, so the click event alone is not reliable here.
 */
function press(e: HTMLElement, act: (ev: Event) => void): void {
  let down: { id: number; x: number; y: number } | null = null;
  const enabled = () => !(e as HTMLButtonElement).disabled;
  e.addEventListener('pointerdown', (p) => { down = p.button === 0 ? { id: p.pointerId, x: p.clientX, y: p.clientY } : null; });
  e.addEventListener('pointercancel', () => { down = null; });
  e.addEventListener('pointerup', (p) => {
    const d = down;
    down = null;
    if (!d || d.id !== p.pointerId || Math.hypot(p.clientX - d.x, p.clientY - d.y) > 9 || !enabled()) return;
    act(p);
    // Counted from the end: a new screen can take longer to build than the browser waits with its click.
    swallowClicks();
  });
  // Only keyboards and assistive tools: a late click of a tap could land on a button of the next screen.
  e.addEventListener('click', (c) => { if (c.detail === 0 && enabled()) act(c); });
}

/** Creates an element. `onpress` is a button press, other `on...` props are listeners, `html` is trusted markup, `text` is plain text. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'onpress') press(e, v as (e: Event) => void);
    else if (typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = String(v);
    else if (k === 'html') e.innerHTML = String(v);
    else if (k === 'text') e.textContent = String(v);
    else if (typeof v === 'boolean') e.toggleAttribute(k, v);
    else if (v !== undefined) e.setAttribute(k, String(v));
  }
  e.append(...children);
  return e;
}

/** Slider that reports the start, every change and the end of a gesture. */
export function slider(
  id: string, label: string, min: number, max: number, value: number,
  on: { begin(): void; input(v: number): void; end(): void },
): { row: HTMLElement; set(v: number): void } {
  const input = el('input', { type: 'range', id, min, max, step: (max - min) / 100, value });
  let active = false;
  const end = () => { if (active) { active = false; on.end(); } };
  input.addEventListener('input', () => {
    if (!active) { active = true; on.begin(); }
    on.input(Number(input.value));
  });
  input.addEventListener('change', end);
  input.addEventListener('pointercancel', end);
  return {
    row: el('label', { class: 'slider', for: id }, el('span', { text: label }), input),
    set: (v) => { if (!active) input.value = String(v); },
  };
}
