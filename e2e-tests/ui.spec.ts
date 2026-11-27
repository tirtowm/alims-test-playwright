import { test, expect, button, action } from './support/alims';
import { readFile } from 'node:fs/promises';
const detail = '/catalog/01M6FG0GYHQQ7YFB3QNEEKPCN8';
const links = [
  ['UI-126', 'Home', '/'],
  ['UI-127', 'Catalog', '/catalog'],
  ['UI-128', 'Library', '/information/library'],
  ['UI-129', 'Help', '/information/help'],
  ['UI-130', 'Member login', '/member/login'],
  ['UI-131', 'Visitor register', '/visitor-register'],
  ['UI-132', 'Librarian access', '/admin/login'],
  ['UI-133', 'Library catalog', '/catalog'],
  ['UI-134', 'About the library', '/information/library'],
  ['UI-135', 'Search guide', '/information/help'],
  ['UI-136', 'Member area', '/member/login'],
  ['UI-138', 'Browse all collections', '/catalog'],
];
for (const [id, label, path] of links)
  test(id + ' ' + label + ' @public', async ({ page }) => {
    await page.goto('/');
    const links = page
      .getByRole('link', {
        name: new RegExp('^' + label + '(?:\\s*[↗→])?$', 'i'),
      })
      .filter({ visible: true });
    const count = await links.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await links.nth(i).click();
      await expect(page).toHaveURL((u) => u.pathname === path);
      await expect(page.locator('main')).toBeVisible();
      await page.goto('/');
    }
  });
test('UI-140 Back to catalog @public', async ({ page }) => {
  await page.goto(detail);
  await page.getByRole('link', { name: /Back to catalog/ }).click();
  await expect(page.locator('#catalog-search')).toBeVisible();
});
test('UI-141 Cite @public', async ({ page }) => {
  await page.goto(detail);
  await page
    .locator('summary')
    .filter({ hasText: /^Cite$/ })
    .click();
  await expect(page.getByRole('textbox', { name: 'Cite' })).toHaveValue(
    /Academic reading/,
  );
});
test('UI-142 Share @public', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: baseURL,
  });
  await page.goto(detail);
  await page
    .locator('summary')
    .filter({ hasText: /^Share$/ })
    .click();
  await expect(page.getByLabel('Permanent catalog link')).toHaveValue(
    page.url(),
  );
  await button(page, 'Copy').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain(detail);
});
test('UI-143 Download MARCXML @public', async ({ page }) => {
  await page.goto(detail);
  const pending = page.waitForEvent('download');
  await action(page, /Download MARCXML/);
  const download = await pending;
  const xml = await readFile((await download.path())!, 'utf8');
  const metadata = await page.evaluate((s) => {
    const d = new DOMParser().parseFromString(s, 'application/xml');
    return [
      d.querySelector('parsererror')?.textContent,
      d.documentElement.textContent,
    ];
  }, xml);
  expect(metadata[0]).toBeFalsy();
  expect(metadata[1]).toContain('Academic reading');
});
test('UI-144 Request to borrow meminta login @public', async ({ page }) => {
  await page.goto(detail);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
});
test('UI-146 Register kiosk @public', async ({ page }) => {
  await page.goto('/visitor-register');
  const link = page.getByRole('link', { name: /Open kiosk mode/ });
  const target = await link.getAttribute('target');
  const next =
    target === '_blank' ? page.waitForEvent('popup') : Promise.resolve(page);
  await link.click();
  await expect(button(await next, /Record visit/)).toBeVisible();
});
