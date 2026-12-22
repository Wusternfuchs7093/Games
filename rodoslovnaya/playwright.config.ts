import { defineConfig } from '@playwright/test';

const phone = (width: number, height: number) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  use: { baseURL: 'http://localhost:4317' },
  webServer: { command: 'npx vite build && npx vite preview --port 4317 --strictPort', port: 4317, reuseExistingServer: true },
  projects: [
    { name: 'small', use: phone(667, 375) },
    { name: 'middle', use: phone(844, 390) },
    { name: 'large', use: phone(932, 430) },
  ],
});
