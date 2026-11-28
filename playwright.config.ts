import { defineConfig, devices } from '@playwright/test';

const viewports = [
  { name: '402x874', width: 402, height: 874 }, // iPhone 17 Pro
  { name: '375x667', width: 375, height: 667 }, // iPhone SE
  { name: '440x956', width: 440, height: 956 }, // iPhone 17 Pro Max
];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173/cardscan/',
    locale: 'it-IT',
    serviceWorkers: 'allow',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/cardscan/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: ['chromium', 'webkit'].flatMap((browser) =>
    viewports.map((vp) => ({
      name: `${browser}-${vp.name}`,
      use: {
        ...(browser === 'chromium' ? devices['Desktop Chrome'] : devices['Desktop Safari']),
        browserName: browser as 'chromium' | 'webkit',
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
        hasTouch: true,
        isMobile: false,
      },
    })),
  ),
});
