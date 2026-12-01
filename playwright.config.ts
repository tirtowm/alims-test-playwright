import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
export default defineConfig({
  testDir: './e2e-tests',
  testIgnore: '**/example.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 90000,
  expect: { timeout: 10000 },
  use: {
    baseURL: process.env.ALIMS_URL || 'https://alims.dev.apu',
    browserName: 'chromium',
    launchOptions: {
      args: process.env.ALIMS_DEV_SPKI && process.env.ALIMS_URL === 'https://alims.dev.apu'
        ? ['--ignore-certificate-errors-spki-list=' + [process.env.ALIMS_DEV_SPKI,process.env.ALIMS_SSO_DEV_SPKI].filter(Boolean).join(',')]
        : [],
    },
    locale: 'en-US',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  reporter: [
    ['./e2e-tests/support/circulation-seed-plan.ts'],
    ['list'],
    ...(process.env.ALIMS_JSON_REPORT
      ? [['json', { outputFile: process.env.ALIMS_JSON_REPORT }] as ['json', { outputFile: string }]]
      : []),
    ['html', { outputFolder: 'playwright-report/alims', open: 'never' }],
  ],
  outputDir: 'test-results/alims',
});

