import { badButtons, expect, jump, middle, state, test } from './game';

test.beforeEach(async ({ page }) => {
  await jump(page, 'ocean');
  await jump(page, 'parts');
});

test('controls are big enough, on the screen and do not overlap', async ({ page }) => {
  await expect(page.locator('#nest')).toBeVisible();
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#menu');
  expect((await state(page)).paused).toBe(true);
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#resume');
  expect((await state(page)).paused).toBe(false);
});

test('two thumbs swim, look around, rise and dash', async ({ page, touch }) => {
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
  await page.tap('#mode-parts');
  await page.tap('#cat-move');
  await page.locator('#part-sail').tap();
  await page.waitForTimeout(100);
  await page.tap('#finish');
  await page.waitForSelector('.ocean');
  const s = await state(page);
  expect(s.generation).toBe(first.generation + 1);
  expect(s.dna).toBe(first.dna - 40);

  // The save returns to the same place.
  await page.waitForTimeout(500);
  await page.reload();
  await page.tap('#continue');
  await page.waitForSelector('.ocean');
  const again = await state(page);
  expect(again.generation).toBe(s.generation);
  expect(again.dna).toBeGreaterThanOrEqual(s.dna);
});

test('drawing stays light and memory does not grow between screens', async ({ page }, info) => {
  test.skip(info.project.name !== 'middle', 'the same on every screen');
  await page.waitForTimeout(3000);
  const a = await state(page);
  console.log('ocean: draw calls', a.calls, 'triangles', a.triangles, 'geometries', a.geometries);
  expect(a.calls).toBeLessThanOrEqual(150);
  // The first visit fills the shared buffers; after it the number must stand still.
  let settled = 0;
  for (let i = 0; i < 4; i++) {
    await page.tap('#nest');
    await page.waitForSelector('#finish');
    await page.waitForTimeout(300);
    await page.tap('#finish');
    await page.waitForSelector('.ocean');
    await page.waitForTimeout(400);
    if (i === 0) settled = (await state(page)).geometries;
  }
  expect((await state(page)).geometries).toBeLessThanOrEqual(settled + 2);
});
