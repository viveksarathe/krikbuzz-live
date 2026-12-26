import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5187';

export default defineConfig({
  workers: 2,
  testDir: './tests/e2e',
  use: { baseURL, browserName: 'chromium', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run dev --workspace=@krikbuzz/web -- --port 5187 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
