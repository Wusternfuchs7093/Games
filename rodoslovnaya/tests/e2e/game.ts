import { expect, test as base, type Page } from '@playwright/test';
import { Fingers, type Point } from './fingers';

export interface Any { [k: string]: any }
export const state = (p: Page): Promise<Any> => p.evaluate(() => (window as never as { rodoslovnaya: { state: Any } }).rodoslovnaya.state);

/** Opens the title screen and fails on any error in the console. */
export const test = base.extend<{ touch: Fingers }>({
  touch: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('/');
    await page.waitForSelector('#new-game');
    await page.waitForSelector('#splash', { state: 'detached' });
    await use(new Fingers(await page.context().newCDPSession(page)));
    expect(errors).toEqual([]);
  }, { auto: true }],
});

/** Jumps with the developer panel. */
export async function jump(page: Page, to: string): Promise<void> {
  await page.tap('#dev');
  await page.tap(`#dev-${to}`);
  await page.waitForTimeout(300);
}

export const middle = async (p: Page, sel: string): Promise<Point> => {
  const b = (await p.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Small, hidden or overlapping buttons of the open screen. */
export const badButtons = (page: Page): Promise<string[]> => page.evaluate(() => {
  const out: string[] = [];
  const list = [...document.querySelectorAll<HTMLElement>('button, input, .stick, .lift')].filter((e) => !e.closest('.swatches')).map((e) => ({ e, name: e.id || e.className || e.textContent, r: e.getBoundingClientRect() })).filter((q) => q.r.width > 0);
  const dialog = [...document.querySelectorAll<HTMLElement>('.menu, .dev-card')].find((m) => !m.hidden);
  const shown = list.filter((q) => (dialog ? dialog.contains(q.e) : true));
  for (const { e, name, r } of shown) {
    if (r.width < 47.9 || r.height < 47.9) out.push(`${name} is small: ${r.width}x${r.height}`);
    if (!e.closest('.strip, .dev-card') && (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) out.push(`${name} is outside`);
  }
  const free = shown.filter((q) => !q.e.closest('.strip, .dev-card'));
  free.forEach((a, i) => free.slice(i + 1).forEach((b) => {
    if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) out.push(`${a.name} covers ${b.name}`);
  }));
  if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
  return out;
});
export { expect };
