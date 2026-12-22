import { badButtons, expect, jump, state, test } from './game';

test('a new kin goes from the title through the meteorite to the cell and is saved', async ({ page }) => {
  await page.tap('#new-game');
  await page.tap('#path-plant');
  await page.fill('#kin-name', 'Листоеды');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#begin');
  await expect.poll(async () => (await state(page)).clock).toBeGreaterThan(0.3);
  await page.tap('#skip');
  await page.waitForSelector('.cell');
  expect((await state(page)).unlocked).toContain('herbivoreMouth');
  await expect.poll(async () => (await state(page)).hatching, { timeout: 30_000 }).toBe(false);
  await page.reload();
  await page.waitForSelector('#continue');
  await expect(page.locator('#continue')).toContainText('Листоеды');
  await page.tap('#continue');
  await page.waitForSelector('.cell');
});

test('three places for saves: play again from the start, delete, full list', async ({ page }) => {
  for (let i = 0; i < 3; i++) {
    await page.tap('#new-game');
    await page.tap('#begin');
    await page.tap('#skip');
    await page.waitForSelector('.cell');
    await jump(page, 'title');
  }
  await page.tap('#new-game');
  await expect(page.locator('.slot')).toHaveCount(3);
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#remove-1');
  await expect(page.locator('.slot.empty')).toHaveCount(0);
  await page.tap('#remove-1');
  await expect(page.locator('#empty-1')).toBeVisible();
  await page.tap('#back');
  await page.waitForSelector('#continue');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#load');
  await page.tap('#replay-0');
  await page.tap('#replay-0');
  await page.waitForSelector('.cell');
});

test('the meteorite scene ends by itself', async ({ page }, info) => {
  test.skip(info.project.name !== 'middle', 'the same on every screen');
  await page.tap('#new-game');
  await page.tap('#begin');
  await page.waitForSelector('.cell', { timeout: 50_000 });
});

test('the developer button opens every place and can be hidden and brought back', async ({ page }) => {
  await page.tap('#dev');
  expect(await badButtons(page)).toEqual([]);
  await page.tap('#dev-close');
  await jump(page, 'cell-3');
  expect((await state(page)).size).toBe(2);
  await jump(page, 'ocean');
  expect((await state(page)).place).toBe('ocean');
  await jump(page, 'dna');
  expect((await state(page)).dna).toBeGreaterThanOrEqual(320);
  await jump(page, 'editor');
  expect((await state(page)).place).toBe('editor');
  await jump(page, 'cell-1');
  expect((await state(page)).place).toBe('cell');
  await jump(page, 'hide');
  await expect(page.locator('#dev')).toHaveCount(0);
  await page.reload();
  await page.waitForSelector('#continue');
  await page.waitForSelector('#splash', { state: 'detached' });
  await expect(page.locator('#dev')).toHaveCount(0);
  for (let i = 0; i < 7; i++) { await page.locator('h1').click(); }
  await expect(page.locator('#dev')).toBeVisible();
});
