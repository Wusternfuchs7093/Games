import { expect, test, type Page } from '@playwright/test';
import { Fingers, type Point } from './fingers';

interface State {
  place: string; player: { x: number; y: number; z: number; heading: number; speed: number }; camera: { yaw: number };
  health: number; stamina: number; dna: number; generation: number; atNest: boolean; paused: boolean; calls: number; triangles: number; geometries: number;
}
const state = (p: Page) => p.evaluate(() => (window as never as { rodoslovnaya: { state: unknown } }).rodoslovnaya.state) as Promise<State>;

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
  await page.tap('#finish');
  await page.waitForSelector('.ocean');
  // The egg has to open first.
  await page.waitForFunction(() => !(window as never as { rodoslovnaya: { view: { hatching: boolean } } }).rodoslovnaya.view.hatching, null, { timeout: 40_000 });
});
test.afterEach(() => expect(errors).toEqual([]));

const middle = async (p: Page, sel: string): Promise<Point> => {
  const b = (await p.locator(sel).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('controls are big enough, on the screen and do not overlap', async ({ page }) => {
  const check = () => page.evaluate(() => {
    const out: string[] = [];
    const list = [...document.querySelectorAll<HTMLElement>('.ocean button, .ocean .stick, .ocean .lift')]
      .map((e) => ({ name: e.id || e.className, r: e.getBoundingClientRect() })).filter((q) => q.r.width > 0);
    for (const { name, r } of list) {
      if (r.width < 47.9 || r.height < 47.9) out.push(`${name} is small`);
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} is outside`);
    }
    if (!document.querySelector<HTMLElement>('.menu')!.hidden) return out;
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) out.push(`${a.name} covers ${b.name}`);
    }));
    return out;
  });
  await expect(page.locator('#nest')).toBeVisible();
  expect(await check()).toEqual([]);
  await page.tap('#menu');
  expect((await state(page)).paused).toBe(true);
  expect(await check()).toEqual([]);
  await page.tap('#resume');
  expect((await state(page)).paused).toBe(false);
});

test('two thumbs swim, look around, rise and dash', async ({ page }) => {
  const size = page.viewportSize()!, stick = await middle(page, '.stick'), lift = await middle(page, '.lift');
  const before = await state(page), look = { x: size.width * 0.62, y: size.height * 0.4 };
  const up = { x: stick.x, y: stick.y - 48 };
  await touch.send('touchStart', [stick]);
  await touch.send('touchMove', [up]);
  await touch.send('touchStart', [up, look]);
  for (let i = 1; i <= 10; i++) {
    await touch.send('touchMove', [up, { x: look.x - i * 7, y: look.y }]);
    await page.waitForTimeout(60);
  }
  await touch.lift(1, { x: look.x - 70, y: look.y });
  const turned = await state(page);
  expect(Math.hypot(turned.player.x - before.player.x, turned.player.z - before.player.z)).toBeGreaterThan(0.3);
  expect(turned.camera.yaw - before.camera.yaw).toBeGreaterThan(0.25);

  // The right thumb goes to the slider, the left one still steers.
  await touch.send('touchStart', [up, lift]);
  await touch.send('touchMove', [up, { x: lift.x, y: lift.y - 70 }]);
  await expect.poll(async () => (await state(page)).player.y, { timeout: 15_000 }).toBeGreaterThan(turned.player.y + 0.8);
  await touch.lift(1, { x: lift.x, y: lift.y - 70 });

  const dash = await middle(page, '#dash');
  await touch.send('touchStart', [up, dash]);
  await expect.poll(async () => (await state(page)).stamina).toBeLessThan(90);
  await touch.send('touchEnd', []);
  await expect.poll(async () => (await state(page)).player.speed, { timeout: 15_000 }).toBeLessThan(0.3);
});

test('the nest opens the editor and lets a new generation out', async ({ page }) => {
  const first = await state(page);
  await page.tap('#nest');
  await page.waitForSelector('#finish');
  await page.waitForTimeout(200);
  expect((await state(page)).place).toBe('editor');
  await page.tap('#tab-move');
  await page.tap('#part-sail');
  await page.waitForTimeout(100);
  await page.tap('#finish');
  await page.waitForSelector('.ocean');
  const s = await state(page);
  expect(s.generation).toBe(first.generation + 1);
  expect(s.dna).toBe(first.dna - 40);

  // The save returns to the same place.
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('.ocean');
  await page.waitForTimeout(300);
  const again = await state(page);
  expect(again.generation).toBe(s.generation);
  expect(again.dna).toBeGreaterThanOrEqual(s.dna);
  await page.tap('#menu');
  await page.tap('#restart');
  await page.tap('#restart');
  await page.waitForSelector('#finish');
  await expect.poll(async () => (await state(page) as never as { generation: number }).generation).toBe(1);
});

test('drawing stays light and memory does not grow between screens', async ({ page }, info) => {
  test.skip(info.project.name !== 'middle', 'the same on every screen');
  await page.waitForTimeout(3000);
  const a = await state(page);
  console.log('ocean: draw calls', a.calls, 'triangles', a.triangles, 'geometries', a.geometries);
  expect(a.calls).toBeLessThanOrEqual(150);
  for (let i = 0; i < 3; i++) {
    await page.tap('#nest');
    await page.waitForSelector('#finish');
    await page.waitForTimeout(300);
    await page.tap('#finish');
    await page.waitForSelector('.ocean');
    await page.waitForTimeout(400);
  }
  expect((await state(page)).geometries).toBeLessThanOrEqual(a.geometries + 3);
});
