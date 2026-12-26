import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PORT ?? 4173);
const out = process.env.OUT_DIR ?? 'dist';
const game = process.env.GAME;

/** Several browsers share one GPU here, so the picture quality is fixed and only a few tests run at once. */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: game ? `.game/${game}/test-results` : 'test-results',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: game ? 2 : 4,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // The `chromium` channel is the full browser, which has a real GPU even when headless.
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium', viewport: { width: 1280, height: 720 } },
    },
    { name: 'firefox', grep: /@smoke/, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', grep: /@smoke/, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // The same server Cloudflare Pages uses, so redirects and 404s behave like production.
    command: `npx wrangler pages dev ${out} --port ${port} --ip 127.0.0.1 --log-level error`,
    url: `http://127.0.0.1:${port}/robots.txt`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
