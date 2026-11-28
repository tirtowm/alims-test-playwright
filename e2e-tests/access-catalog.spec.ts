import { test, expect, login, button, fresh } from './support/alims';
const title = '[DUMMY] Strategi Literasi Informasi Mahasiswa';
const isbn = '9780003000191',
  barcode = '00301020260019';

test('AL-001 UI-148 Login admin @P0', async ({ page }) => {
  await login(page, 'Admin');
  await expect(
    page.getByRole('heading', { name: 'Library overview' }).first(),
  ).toBeVisible();
});
test('AL-002 UI-147 UI-153 Login dan logout member @P0', async ({ page }) => {
  await login(page, 'Member');
  await expect(page.locator('main')).toContainText(
    process.env.MEMBER_EMAIL || process.env.MEMBER_USER!,
  );
  await button(page, 'Account menu').click();
  await expect(button(page, 'Sign out')).toBeVisible();
  await test.info().attach('menu-logout', { body: await page.screenshot(), contentType: 'image/png' });
  await button(page, 'Sign out').click();
  await page.goto('/member/history');
  await expect(page).toHaveURL(/\/member\/login/);
});
test('AL-003 Member dibatasi pada admin @P0', async ({ session }) => {
  const p = await session('Member');
  const r = await p.goto('/admin');
  expect(r?.status()).toBe(403);
  await expect(p.getByText('Access is restricted')).toBeVisible();
  await p.goto('/member');
  await expect(p).toHaveURL(u => u.pathname === '/member');
  await expect(p.getByText('Member area', { exact: true })).toBeVisible();
});
for (const query of [title, 'Aditya Nugroho', isbn, barcode]) {
  test('AL-006 UI-137 Cari ' + query + ' @P0', async ({ page }) => {
    await page.goto('/');
    await page.locator('#home-search').fill(query);
    await button(page, /Search catalog/).click();
    await page.getByRole('link', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(
      page.locator('.availability-row').filter({ hasText: barcode }),
    ).toBeVisible();
    await expect(page.locator('main')).toContainText(isbn);
  });
}
test('AL-007 UI-139 Hasil kosong dan reset @P1', async ({ page }) => {
  await page.goto('/catalog');
  const initialType = await page.locator('#type').inputValue();
  const initialLanguage = await page.locator('#language-filter').inputValue();
  await page.locator('#type').selectOption({ label: 'Book' });
  await page.locator('#language-filter').selectOption({ label: 'Indonesian' });
  await expect(page.locator('#type option:checked')).toHaveText('Book');
  await page.locator('#catalog-search').fill(fresh('Tidak ada'));
  await expect(
    page.getByText('No matching collections', { exact: true }),
  ).toBeVisible();
  await page.locator('#catalog-search').fill('');
  await page
    .getByRole('region', { name: 'Explore collections', exact: true })
    .getByRole('button', { name: 'Reset filters', exact: true })
    .click();
  await expect(page.locator('#catalog-search')).toHaveValue('');
  await expect(page.locator('#type')).toHaveValue(initialType);
  await expect(page.locator('#language-filter')).toHaveValue(initialLanguage);
  await expect(page.getByRole('heading',{level:3}).getByRole('link').first()).toBeVisible();
});
