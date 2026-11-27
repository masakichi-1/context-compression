import { defineConfig, devices } from '@playwright/test';

/**
 * Chromium runs every test. In CI, Firefox and WebKit also run the
 * cross-browser subset tagged @compat (screens, data loading, layout, 2D views)
 * — the 3D tests need GPU-less WebGL, which is very slow there.
 */
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './src/tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(ci
      ? [
          { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@compat/ },
          { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@compat/ },
        ]
      : []),
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
