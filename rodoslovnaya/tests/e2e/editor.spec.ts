import type { Page } from '@playwright/test';
import type { Point } from './fingers';
import { badButtons, expect, jump, middle, state, test } from './game';

const locate = (p: Page, what: object) =>
  p.evaluate((w) => (window as never as { rodoslovnaya: { locate(w: object): Point } }).rodoslovnaya.locate(w), what);
const span = (s: { genome: { spine: { z: number }[] } }) => s.genome.spine[0]!.z - s.genome.spine[s.genome.spine.length - 1]!.z;

test.beforeEach(async ({ page }) => {
  await jump(page, 'ocean');
  await jump(page, 'parts');
  await jump(page, 'dna');
  await jump(page, 'editor');
  await page.waitForTimeout(400);
});

test('every button is big enough, on the screen and free', async ({ page }) => {
  for (const m of ['body', 'parts', 'upgrade', 'paint']) {
    await page.tap(`#mode-${m}`);
    await page.waitForTimeout(60);
    expect(await badButtons(page), m).toEqual([]);
  }
  await page.tap('#mode-parts');
  for (const c of ['mouth', 'attack', 'defence', 'senses', 'move']) {
    await page.tap(`#cat-${c}`);
    expect(await page.locator('.card').count(), c).toBeGreaterThan(1);
    expect(await badButtons(page), c).toEqual([]);
  }
  await page.locator('#part-fins').tap();
  await page.waitForTimeout(60);
  expect(await badButtons(page), 'inspector').toEqual([]);
  await page.tap('#test');
  await page.waitForTimeout(60);
  expect(await badButtons(page), 'test').toEqual([]);
});

test('fingers pull the nose, bend the back and undo', async ({ page, touch }) => {
  const a = await state(page), nose = await locate(page, { end: 'nose' });
  await touch.drag(nose, { x: nose.x - 45, y: nose.y });
  const b = await state(page);
  expect(span(b as never)).toBeGreaterThan(span(a as never) + 0.15);
  await page.waitForTimeout(500);
  const back = await locate(page, { vertebra: 2 });
  await touch.drag(back, { x: back.x, y: back.y - 36 });
  const c = await state(page);
  expect(c.genome.spine[2].y).toBeGreaterThan(b.genome.spine[2].y + 0.06);
  await page.tap('#undo');
  await page.tap('#undo');
  await expect.poll(async () => (await state(page)).genome).toEqual(a.genome);
});

test('two fingers bring the body closer, a sideways swipe turns the camera', async ({ page, touch }) => {
  const a = await state(page), p = await locate(page, { vertebra: 2 });
  await touch.send('touchStart', [{ x: p.x - 20, y: p.y }]);
  await touch.send('touchStart', [{ x: p.x - 20, y: p.y }, { x: p.x + 20, y: p.y }]);
  for (let i = 1; i <= 6; i++) await touch.send('touchMove', [{ x: p.x - 20 - i * 2, y: p.y }, { x: p.x + 20 + i * 2, y: p.y }]);
  await touch.send('touchEnd', []);
  const b = await state(page);
  expect(b.distance).toBeLessThan(a.distance * 0.85);
  expect(b.genome).toEqual(a.genome);
  await page.tap('#zoom-out');
  await expect.poll(async () => (await state(page)).distance).toBeGreaterThan(b.distance);
  await touch.drag(p, { x: p.x + 70, y: p.y });
  expect((await state(page)).genome).toEqual(b.genome);
  // A tap chooses a place, the slider changes only it.
  await page.waitForTimeout(300);
  await touch.send('touchStart', [await locate(page, { vertebra: 3 })]);
  await touch.send('touchEnd', []);
  await expect.poll(async () => { const s = await state(page); return s.spot !== null || s.selected !== null; }).toBe(true);
});

test('an upgrade costs what the button says and the slider grows the body', async ({ page, touch }) => {
  await page.tap('#mode-upgrade');
  const a = await state(page), up = page.locator('.card.grow button').first(), price = parseInt((await up.locator('b').textContent())!);
  await up.tap();
  await expect.poll(async () => (await state(page)).dna).toBe(a.dna - price);
  await page.tap('#mode-body');
  const b = await state(page), at = await middle(page, '#body-size');
  await touch.drag(at, { x: at.x + 45, y: at.y });
  await expect.poll(async () => span(await state(page) as never)).toBeGreaterThan(span(b as never) + 0.1);
});

test('a card is pulled onto the body, moved and thrown away', async ({ page, touch }) => {
  await page.tap('#mode-parts');
  await page.tap('#cat-attack');
  const { dna } = await state(page);
  await page.locator('#part-spikes').scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const card = await middle(page, '#part-spikes'), body = await locate(page, { vertebra: 2 });
  await touch.send('touchStart', [card]);
  for (let i = 1; i <= 4; i++) await touch.send('touchMove', [{ x: card.x, y: card.y - i * 16 }]);
  for (let i = 1; i <= 8; i++) await touch.send('touchMove', [{ x: card.x + ((body.x - card.x) * i) / 8, y: card.y - 64 + ((body.y + 38 - card.y + 64) * i) / 8 }]);
  await touch.send('touchEnd', []);
  let s = await state(page);
  const spikes = s.genome.parts.find((p: { kind: string }) => p.kind === 'spikes');
  expect(spikes).toBeDefined();
  expect(s.dna).toBe(dna - 35);
  expect(s.selected).toBe(spikes.uid);
  await page.waitForTimeout(150);
  const tail = await locate(page, { vertebra: 4 });
  await touch.drag(await locate(page, { part: spikes.uid }), { x: tail.x, y: tail.y + 38 });
  s = await state(page);
  expect(Math.abs(s.genome.parts.find((p: { uid: number }) => p.uid === spikes.uid).t - spikes.t)).toBeGreaterThan(0.1);
  await page.waitForTimeout(150);
  await touch.drag(await locate(page, { part: spikes.uid }), { x: 170, y: 100 });
  s = await state(page);
  expect(s.genome.parts.some((p: { kind: string }) => p.kind === 'spikes')).toBe(false);
  expect(s.dna).toBe(dna);
});

test('a swipe along the strip scrolls it and adds nothing', async ({ page, touch }) => {
  await page.tap('#mode-parts');
  await page.tap('#cat-defence');
  await page.waitForTimeout(80);
  const card = await middle(page, '.card:nth-of-type(2)');
  await touch.drag(card, { x: card.x - 200, y: card.y });
  await page.waitForTimeout(200);
  expect((await state(page)).canUndo).toBe(false);
  expect(await page.locator('.strip').evaluate((e) => e.scrollLeft)).toBeGreaterThan(60);
});

test('unfinished work in the editor survives a reload', async ({ page }) => {
  await page.tap('#random');
  await page.waitForTimeout(200);
  const s = await state(page);
  await page.reload();
  await page.waitForSelector('#continue');
  await page.tap('#continue');
  await page.waitForSelector('#finish');
  const again = await state(page);
  expect(again.genome).toEqual(s.genome);
  expect(again.dna).toBe(s.dna);
});

test('two thumbs steer in the test run; a parade of 50 bodies stays within 150 draw calls', async ({ page, touch }, info) => {
  test.skip(info.project.name !== 'middle', 'the same on every screen');
  await page.tap('#test');
  await page.waitForTimeout(150);
  const c = await middle(page, '.stick'), up = { x: c.x, y: c.y - 50 };
  await touch.send('touchStart', [c]);
  await touch.send('touchMove', [up]);
  await expect.poll(async () => { const { motion } = await state(page); return Math.hypot(motion.x, motion.z); }, { timeout: 15_000 }).toBeGreaterThan(0.2);
  await touch.send('touchEnd', []);
  await page.tap('#parade');
  for (const form of ['water', 'land']) {
    if (form === 'land') await page.tap('#form');
    await page.waitForTimeout(5000);
    const s = await state(page);
    expect(s.form).toBe(form);
    console.log(form, 'draw calls', s.calls);
    expect(s.calls).toBeLessThanOrEqual(150);
  }
  await page.tap('#back');
  await expect.poll(async () => (await state(page)).form).toBe('water');
});
