import { expect, test, type CDPSession, type Page } from '@playwright/test';

interface Point { x: number; y: number }
interface State {
  genome: { spine: { z: number; y: number; r: number }[]; parts: { uid: number; kind: string; t: number; a: number }[] };
  dna: number; canUndo: boolean; mode: string; form: string; selected: number | null; generation: number; calls: number;
  motion: { x: number; z: number; speed: number };
}

const state = (p: Page) => p.evaluate(() => (window as never as { rodoslovnaya: { state: unknown } }).rodoslovnaya.state) as Promise<State>;
const locate = (p: Page, what: object) =>
  p.evaluate((w) => (window as never as { rodoslovnaya: { locate(w: object): Point } }).rodoslovnaya.locate(w), what);

/** Real touches, several fingers at once. */
class Fingers {
  constructor(private readonly cdp: CDPSession) {}
  send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) {
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((q, id) => ({ ...q, id })) });
  }
  async drag(from: Point, to: Point, steps = 8) {
    await this.send('touchStart', [from]);
    for (let i = 1; i <= steps; i++) await this.send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await this.send('touchEnd', []);
  }
}

let errors: string[] = [];
let touch: Fingers;

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await page.waitForSelector('#finish');
  await page.waitForTimeout(300);
  touch = new Fingers(await page.context().newCDPSession(page));
});
test.afterEach(() => expect(errors).toEqual([]));

const centre = async (p: Page, sel: string): Promise<Point> => {
  const b = (await p.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 40) };
};

test('every button is big enough and on the screen', async ({ page }) => {
  const check = async (where: string) => {
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      for (const b of document.querySelectorAll<HTMLElement>('button, input')) {
        const r = b.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.width < 47.9 || r.height < 47.9) out.push(`${b.id || b.textContent}: ${r.width}x${r.height}`);
        if (r.left < 0 || r.right > innerWidth + 0.5 || (!b.closest('.content') && (r.top < 0 || r.bottom > innerHeight + 0.5))) out.push(`${b.id}: outside`);
      }
      if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
      const c = document.querySelector('.content')!;
      if (c.scrollWidth > c.clientWidth + 1) out.push('panel scrolls sideways');
      return out;
    });
    expect(bad, where).toEqual([]);
  };
  for (const t of ['body', 'mouth', 'senses', 'move', 'fight', 'special', 'paint']) {
    await page.tap(`#tab-${t}`);
    await page.waitForTimeout(60);
    await check(t);
  }
  await page.tap('#tab-move');
  await page.tap('#part-fins');
  await page.waitForTimeout(60);
  await check('inspector');
  await page.tap('#test');
  await page.waitForTimeout(60);
  await check('test');
});

test('a finger drags a vertebra and undo takes one step back', async ({ page }) => {
  const before = await state(page);
  const p = await locate(page, { vertebra: 2 });
  await touch.drag(p, { x: p.x, y: p.y - 40 });
  const after = await state(page);
  expect(after.genome.spine[2]!.y).toBeGreaterThan(before.genome.spine[2]!.y + 0.08);
  await page.tap('#undo');
  await expect.poll(async () => (await state(page)).genome).toEqual(before.genome);
  expect((await state(page)).canUndo).toBe(false);
});

test('a card is dragged onto the body, moved and thrown away', async ({ page }) => {
  await page.tap('#tab-fight');
  await page.waitForTimeout(80);
  const card = await centre(page, '#part-spikes');
  const body = await locate(page, { vertebra: 2 });
  await touch.drag(card, { x: body.x, y: body.y + 38 });
  let s = await state(page);
  const spikes = s.genome.parts.find((p) => p.kind === 'spikes')!;
  expect(spikes).toBeDefined();
  expect(s.dna).toBe(365);
  await page.waitForTimeout(150);

  const from = await locate(page, { part: spikes.uid });
  const tail = await locate(page, { vertebra: 4 });
  await touch.drag(from, { x: tail.x, y: tail.y + 38 });
  s = await state(page);
  expect(Math.abs(s.genome.parts.find((p) => p.uid === spikes.uid)!.t - spikes.t)).toBeGreaterThan(0.1);
  await page.waitForTimeout(150);

  await touch.drag(await locate(page, { part: spikes.uid }), { x: 20, y: 150 });
  s = await state(page);
  expect(s.genome.parts.some((p) => p.kind === 'spikes')).toBe(false);
  expect(s.dna).toBe(400);
  await page.tap('#undo');
  await expect.poll(async () => (await state(page)).genome.parts.some((p) => p.kind === 'spikes')).toBe(true);
});

test('scrolling the list adds nothing', async ({ page }) => {
  await page.tap('#tab-fight');
  await page.waitForTimeout(80);
  const card = await centre(page, '#part-spikes');
  await touch.drag({ x: card.x, y: card.y + 60 }, { x: card.x, y: card.y - 60 });
  await page.waitForTimeout(200);
  expect((await state(page)).canUndo).toBe(false);
  expect(await page.locator('.content').evaluate((e) => e.scrollTop)).toBeGreaterThan(20);
});

test('two thumbs steer and look around at once', async ({ page }) => {
  await page.tap('#test');
  await page.waitForTimeout(150);
  const stick = await centre(page, '.stick');
  const base = (await page.locator('.stick').boundingBox())!;
  const c = { x: base.x + base.width / 2, y: base.y + base.height / 2 };
  const size = page.viewportSize()!;
  const look = { x: size.width * 0.75, y: size.height * 0.5 };
  await touch.send('touchStart', [c]);
  await touch.send('touchMove', [{ x: c.x, y: c.y - 50 }]);
  await touch.send('touchStart', [{ x: c.x, y: c.y - 50 }, look]);
  for (let i = 1; i <= 12; i++) {
    await touch.send('touchMove', [{ x: c.x, y: c.y - 50 }, { x: look.x + i * 8, y: look.y }]);
    await page.waitForTimeout(60);
  }
  const s = await state(page);
  expect(stick.x).toBeGreaterThan(0);
  expect(Math.hypot(s.motion.x, s.motion.z)).toBeGreaterThan(0.2);
  // The camera turned under the second finger, so the path is not straight ahead any more.
  expect(Math.abs(s.motion.x)).toBeGreaterThan(0.01);
  await touch.send('touchEnd', []);
  await page.tap('#back');
  await expect.poll(async () => (await state(page)).mode).toBe('edit');
});

test('the body survives a reload', async ({ page }) => {
  await page.tap('#random');
  await page.tap('#form');
  await page.tap('#finish');
  await expect.poll(async () => (await state(page)).generation).toBe(2);
  const s = await state(page);
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('#finish');
  await page.waitForTimeout(200);
  const again = await state(page);
  expect(again.genome).toEqual(s.genome);
  expect(again.form).toBe('land');
  expect(again.generation).toBe(2);
});

test('a parade of 50 bodies stays within 150 draw calls', async ({ page }, info) => {
  test.skip(info.project.name !== 'middle', 'the crowd is the same on every screen');
  await page.tap('#test');
  for (const form of ['water', 'land']) {
    if (form === 'land') await page.tap('#form');
    if (form === 'water') await page.tap('#parade');
    await page.waitForTimeout(9000);
    const s = await state(page);
    expect(s.form).toBe(form);
    console.log(form, 'draw calls', s.calls);
    expect(s.calls).toBeLessThanOrEqual(150);
  }
});
