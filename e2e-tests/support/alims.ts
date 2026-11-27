import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import scenarios from '../data/cases.json';
import template from '../../fixtures.example.json';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export { expect };
export type Role = 'Admin' | 'Member' | 'MemberB' | 'Reviewer' | 'Approver' | 'Publik';
type SessionRole=Role|'QaA'|'QaB';
export const fresh = (name: string) =>
  '[Playwright] ' + name + ' ' + randomUUID().slice(0, 8);
export function env(name: string) {
  const value = process.env[name];
  if (!value) throw Error('Isi ' + name + ' di .env');
  return value;
}
export async function login(page: Page, role: Exclude<Role, 'Publik' | 'QaA' | 'QaB'>) {
  const prefix = {
    Admin: 'ADMIN',
    Member: 'MEMBER',
    MemberB: 'MEMBER_B',
    Approver: 'APPROVER',
    Reviewer: 'REVIEWER',
  }[role];
  const staff = role === 'Admin' || role === 'Approver' || role === 'Reviewer';
  await page.goto(staff ? '/admin/login' : '/member/login');
  await page.locator('[name=identifier]').fill(env(prefix + '_USER'));
  await page.getByLabel('Password').fill(env(prefix + '_PASSWORD'));
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(
    (u) => u.pathname === (staff ? '/admin' : '/member'),
  );
}
type Session = (role: SessionRole) => Promise<Page>;
type Sessions = Map<Role, Awaited<ReturnType<BrowserContext['storageState']>>>;
export const test = base.extend<{ session: Session }, { authCache: Sessions }>({
  authCache: [
    async ({}, use) => {
      await use(new Map());
    },
    { scope: 'worker' },
  ],
  session: async ({ browser, baseURL, authCache }, use) => {
    const pages = new Map<SessionRole, Page>();
    try {
      await use(async (role) => {
        const existing = pages.get(role);
        if (existing) return existing;
        const state = role==='QaA'||role==='QaB'?undefined:authCache.get(role);
        const context = await browser.newContext({
          baseURL,
          storageState: state,
          timezoneId: 'Asia/Jakarta',
          locale: 'en-US',
        });
        const page = await context.newPage();
        pages.set(role, page);
        if (role !== 'Publik' && role !== 'QaA' && role !== 'QaB' && !state) {
          await login(page, role);
          authCache.set(role, await context.storageState());
        }
        return page;
      });
    } finally {
      for (const [role, page] of pages) {
        const context = page.context();
        try {
          if (role !== 'Publik' && role !== 'QaA' && role !== 'QaB') {
            if (page.isClosed() || new URL(page.url()).pathname.endsWith('/login')) authCache.delete(role);
            else authCache.set(role, await context.storageState());
          }
        } finally {
          await context.close();
        }
      }
    }
  },
});
export function input(page: Page, name: string) {
  return page.locator('[name="' + name + '"]:visible');
}
export function button(page: Page, name: string | RegExp) {
  return page.getByRole('button', { name, exact: typeof name === 'string' });
}
export async function action(page: Page, name: string | RegExp) {
  const target = button(page, name).or(
    page.getByRole('link', { name, exact: typeof name === 'string' }),
  );
  await target.click();
}
export const row = (page: Page, text: string) =>
  page.getByRole('row').filter({ hasText: text });
export async function visit(page: Page, path: string) {
  let response = await page.goto(path);
  if (response?.status() === 429) {
    const after = await response.headerValue('retry-after');
    const seconds = after && /^\d+$/.test(after) ? Number(after) : 60;
    await new Promise(resolve => setTimeout(resolve, (seconds + 1) * 1000));
    response = await page.goto(path);
  }
  expect(response?.ok(), 'GET '+path+' HTTP '+response?.status()).toBeTruthy();
  await expect(page).not.toHaveURL(/\/(admin|member)\/login(?:\?|$)/);
}
export function fixture(id: string): Record<string, string> {
  const path = 'fixtures.local.json';
  if (!existsSync(path))
    throw Error(
      'Salin fixtures.example.json menjadi ' +
        path +
        ' dan siapkan data untuk ' +
        id,
    );
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const values = { ...data.shared, ...data[id] };
  const required = (template as Record<string, Record<string, string>>)[id];
  for (const key of Object.keys(required ?? {})) {
    if (
      typeof values[key] !== 'string' ||
      !values[key].trim() ||
      values[key].startsWith('ISI_')
    )
      throw Error(
        id + ' memerlukan ' + key + ' di fixtures.local.json sebelum tes.',
      );
    if (
      key.endsWith('Path') &&
      !['pdfPath'].includes(key) &&
      !/^\/(?!\/)/.test(values[key])
    )
      throw Error(id + ' memerlukan path relatif ALiMS untuk ' + key);
  }
  return values;
}
test.afterEach(async ({}, info) => {
  const ids: string[] = info.title.match(/AL-\d{3}/g) ?? [];
  const plan = scenarios.filter((c) => ids.includes(c.ID));
  if (plan.length)
    await info.attach('testplan-dan-cleanup.json', {
      body: JSON.stringify(plan, null, 2),
      contentType: 'application/json',
    });
});
export function writes() {
  test.skip(
    process.env.ALIMS_WRITE !== '1',
    'Aktifkan ALIMS_WRITE=1 hanya pada data dan tenant uji.',
  );
}
