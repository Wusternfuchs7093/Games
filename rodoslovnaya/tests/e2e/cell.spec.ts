import { badButtons, expect, jump, middle, state, test } from './game';

test.beforeEach(async ({ page }) => { await jump(page, 'cell-1'); });

test('the cell follows a finger; there is no dash without a jet', async ({ page, touch }) => {
  expect(await badButtons(page)).toEqual([]);
  await expect(page.locator('#dash')).toBeHidden();
  await expect(page.locator('#zap')).toBeHidden();
  await expect(page.locator('.stamina')).toBeHidden();
  const size = page.viewportSize()!, a = await state(page), at = { x: size.width * 0.32, y: size.height * 0.5 };
  await touch.send('touchStart', [at]);
  await expect.poll(async () => { const s = await state(page); return a.player.x - s.player.x; }, { timeout: 15_000 }).toBeGreaterThan(0.3);
  await touch.send('touchStart', [at, { x: size.width * 0.6, y: size.height * 0.6 }]);
  await touch.send('touchEnd', []);
  expect((await state(page)).stamina).toBe(100);
  await page.tap('#menu');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#how');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#how-close');
  await page.tap('#resume');
  expect((await state(page)).paused).toBe(false);
});

test('a jet gives a dash and an electric organ gives a discharge', async ({ page, touch }) => {
  await jump(page, 'immortal');
  await page.tap('#dev-close');
  await jump(page, 'parts');
  await jump(page, 'dna');
  await jump(page, 'editor');
  await page.tap('#mode-parts');
  await page.tap('#cat-move');
  await page.tap('#part-jet');
  await page.tap('#cat-attack');
  await page.tap('#part-electro');
  await page.tap('#finish');
  await page.waitForSelector('.cell');
  await expect(page.locator('#zap')).toBeVisible();
  expect(await badButtons(page)).toEqual([]);
  await expect.poll(async () => (await state(page)).hatching, { timeout: 30_000 }).toBe(false);
  for (const [id, value] of [['#dash', 'stamina'], ['#zap', 'charge']] as const) {
    const full = (await state(page))[value];
    await touch.send('touchStart', [await middle(page, id)]);
    await touch.send('touchEnd', []);
    await expect.poll(async () => (await state(page))[value], { message: id }).toBeLessThan(full);
  }
});

test('the pair opens the editor with cell parts only, the offspring goes on', async ({ page }) => {
  const a = await state(page);
  await jump(page, 'immortal');
  await page.tap('#dev-close');
  await page.tap('#mate');
  await page.waitForSelector('#finish', { timeout: 50_000 });
  await page.tap('#mode-parts');
  await page.tap('#cat-move');
  await expect(page.locator('#part-flagellum')).toBeVisible();
  await expect(page.locator('#part-fins')).toHaveCount(0);
  await expect(page.locator('.unknown').first()).toBeAttached();
  await page.tap('#finish');
  await page.waitForSelector('.cell');
  expect((await state(page)).generation).toBe(a.generation + 1);
});

test('a grown cell becomes a fish in the ocean', async ({ page }) => {
  await jump(page, 'finish');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#go');
  await page.waitForSelector('#finish');
  const kinds = (await state(page)).genome.parts.map((p: { kind: string }) => p.kind);
  expect(kinds).toContain('tailFin');
  expect(kinds).not.toContain('flagellum');
  await page.tap('#finish');
  await page.waitForSelector('.ocean');
  await page.waitForTimeout(1200);
  // The tap on the finish button must not reach the pause button that appears in the same place.
  expect((await state(page)).paused).toBe(false);
});

test('drawing the pond stays light', async ({ page }, info) => {
  test.skip(info.project.name !== 'middle', 'the same on every screen');
  await page.waitForTimeout(1500);
  const s = await state(page);
  console.log('cell: draw calls', s.calls, 'triangles', s.triangles);
  expect(s.calls).toBeLessThanOrEqual(150);
});
