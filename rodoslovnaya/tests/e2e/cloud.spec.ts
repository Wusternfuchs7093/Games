import { expect, test } from '@playwright/test';

/** A stand-in for the account storage of a claude.ai page. */
const host = (stored: Record<string, unknown>, cached = false) => `
  window.cloud = ${JSON.stringify(stored)};
  window.claude = { use: async (n) => {
    if (n === 'user') return { id: async () => 'u1' };
    if (n !== 'db') return null;
    await new Promise((ok) => setTimeout(ok, 1500));
    return { doc: (p) => ({ get: async () => ({ exists: p in window.cloud, data: () => window.cloud[p], metadata: { fromCache: ${cached} } }), set: async (v) => { window.cloud[p] = v; } }) };
  } };`;
const old = { version: 3, updated: 5e11, stage: 'cell', place: 'stage', lineage: { name: 'Старики', diet: 'meat', generation: 9, dna: 50 }, starts: {} };
const cloud = (page: import('@playwright/test').Page) => page.evaluate(() => (window as never as { cloud: Record<string, { json: string }> }).cloud);
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'middle', 'the same on every screen'); });

test('a kin from another device appears and is not overwritten by a new one', async ({ page }) => {
  await page.addInitScript(host({ 'data/users/u1/slot0': { json: JSON.stringify(old) } }));
  await page.goto('/');
  await page.tap('#new-game');
  await page.tap('#begin');
  await page.tap('#skip');
  await page.waitForSelector('.cell');
  await expect.poll(async () => Object.keys(await cloud(page)).length, { timeout: 15_000 }).toBe(2);
  const names = Object.values(await cloud(page)).map((d) => JSON.parse(d.json).lineage.name);
  expect(names.sort()).toEqual(['', 'Старики']);
});

test('the open game goes on from the newer copy of another device', async ({ page }) => {
  await page.goto('/');
  await page.tap('#new-game');
  await page.tap('#begin');
  await page.tap('#skip');
  await page.waitForSelector('.cell');
  await page.waitForTimeout(400);
  await page.addInitScript(host({ 'data/users/u1/slot0': { json: JSON.stringify({ ...old, updated: 9e14 }) } }));
  await page.reload();
  await page.tap('#continue');
  await expect.poll(() => page.evaluate(() => (window as never as { rodoslovnaya: { state: { generation: number } } }).rodoslovnaya.state.generation), { timeout: 15_000 }).toBe(9);
});

test('an answer from the cache alone stops writing to the account', async ({ page }) => {
  await page.addInitScript(host({}, true));
  await page.goto('/');
  await page.tap('#new-game');
  await page.tap('#begin');
  await page.tap('#skip');
  await page.waitForSelector('.cell');
  await page.waitForTimeout(3000);
  expect(Object.keys(await cloud(page))).toEqual([]);
});
