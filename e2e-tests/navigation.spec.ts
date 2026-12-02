import { test, expect, login, type Role } from './support/alims';
import routes from './data/routes.json';
import { type BrowserContext, type Page } from '@playwright/test';

type NavigationStates = Map<Role, Awaited<ReturnType<BrowserContext['storageState']>>>;
const navigationTest = test.extend<{
  navigationPage: (role: Role) => Promise<Page>;
}, { navigationStates: NavigationStates }>({
  navigationStates: [async ({}, use) => { await use(new Map()); }, { scope: 'worker' }],
  navigationPage: async ({ browser, baseURL, navigationStates }, use) => {
    let context: BrowserContext | undefined;
    try {
      await use(async role => {
        context = await browser.newContext({
          baseURL, storageState: navigationStates.get(role),
          timezoneId: 'Asia/Jakarta', locale: 'en-US',
        });
        return context.newPage();
      });
    } finally {
      await context?.close();
    }
  },
});

async function inventory(page: Page) {
  return page
    .locator(
      'a[href],button,summary,input[type=submit],[role=button],[role=link]',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((el) => el.getClientRects().length)
        .map((el) => ({
          label:
            el.getAttribute('aria-label') ||
            el.textContent?.trim() ||
            el.getAttribute('title') ||
            el.getAttribute('value'),
          href: el.getAttribute('href'),
          disabled: el.matches(':disabled,[aria-disabled=true]'),
        })),
    );
}
for (const [index, route] of routes.entries()) {
  const role = route['Role eksplorasi'] as Role;
  const path = route['URL relatif'];
  const id =
    role === 'Admin' ? 'AL-004' : role === 'Member' ? 'AL-005' : 'Publik';
  const ui =
    role === 'Publik' ? '' : 'UI-' + String(index + 1).padStart(3, '0');
  navigationTest(
    id + ' ' + ui + ' ' + role + ' ' + path + ' @navigation @P0',
    async ({ navigationPage, navigationStates }, info) => {
      let page = await navigationPage(role);
      let target = path;
      if (role === 'Publik') await page.goto(path);
      else {
        const dashboard = role === 'Admin' ? '/admin' : '/member';
        const authenticate = async () => {
          navigationStates.delete(role);
          await login(page, role);
          navigationStates.set(role, await page.context().storageState());
        };
        if (!navigationStates.has(role)) await authenticate();
        if (path === '/member/card/download') {
          await page.goto(dashboard);
          if (new URL(page.url()).pathname === '/member/login') await authenticate();
          const card = page.getByRole('link', { name: route.Menu, exact: true });
          expect(new URL((await card.getAttribute('href'))!, page.url()).pathname).toBe(path);
          const [download] = await Promise.all([page.waitForEvent('download'), card.click()]);
          expect(await download.failure()).toBeNull();
          return;
        }
        const followFromDashboard = async () => {
        await page.goto(dashboard);
        if (new URL(page.url()).pathname === dashboard + '/login') {
          await info.attach('sesi-dashboard', { body: 'Sesi sebelumnya kembali ke login sebelum menu diklik.' });
          await authenticate();
        }
        await expect(page).toHaveURL(u => u.pathname === dashboard);
        const links = page.locator('a[href]');
        const href = await links.evaluateAll((els, p) => {
          return els
            .map((el) => (el as HTMLAnchorElement).href)
            .find((s) => {
              const u = new URL(s);
              return u.pathname + u.search + u.hash === p;
            });
        }, path);
        expect(href, 'Tautan tujuan tersedia pada dashboard').toBeTruthy();
        const url = new URL(href!);
        target = url.pathname + url.search + url.hash;

        // Sebagian pintasan berada di menu pencarian atau grup sidebar yang tertutup.
        const candidate = page.locator(
          'a[href="' + href + '"],a[href="' + target + '"]',
        );
        if (role === 'Member' && path === '/member#profile') {
          await page.getByRole('button', { name: 'Account menu', exact: true }).click();
        } else if (!(await candidate.filter({ visible: true }).count())) {
          const group = candidate
            .first()
            .locator(
              'xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," fi-sidebar-group ")][1]',
            );
          if (await group.count())
            await group.locator('.fi-sidebar-group-button').first().click();
          else {
            await page.keyboard.press('Control+k');
            const search = page
              .getByRole('searchbox')
              .or(page.getByPlaceholder(/search menus/i))
              .filter({ visible: true })
              .first();
            if (await search.count())
              await search.fill(route.Menu.split('\n')[0]);
          }
        }
        const link = candidate.filter({ visible: true }).first();
        await expect(
          link,
          'Tautan harus dapat dijangkau pengguna',
        ).toBeVisible();
        if (role === 'Member' && path === '/member#profile')
          await info.attach('menu-profil', { body: await page.screenshot(), contentType: 'image/png' });
        const opensTab = (await link.getAttribute('target')) === '_blank';
        if (opensTab) {
          const next = page.waitForEvent('popup');
          await link.click();
          page = await next;
        } else await link.click();
        };
        await followFromDashboard();
        if(new URL(page.url()).pathname.endsWith('/login') && !target.endsWith('/login')){
          await info.attach('redirect-login',{body:'Sesi dikembalikan ke login saat membuka '+target});
          await authenticate();
          await followFromDashboard();
        }
      }
      await expect(page).toHaveURL(
        (u) => u.pathname + u.search + u.hash === target,
      );
      const hash = new URL(page.url()).hash;
      if (hash) await expect(page.locator(hash)).toBeInViewport();
      else if (role !== 'Member') {
        const marker = route['Heading atau penanda dari pemetaan'];
        if (role === 'Admin') {
          const heading = page.getByRole('heading', { level: 1 }).first();
          await expect(heading).toBeVisible();
          const title = (await heading.innerText()).trim().replace(/\s+/g, ' ');
          expect(title).not.toBe('');
          expect(marker === title || marker.startsWith(title + ' / '), 'Heading aktual: ' + title + '; inventaris: ' + marker).toBeTruthy();
        } else await expect(page.locator('body')).toContainText(marker);
      } else {
        const headings: Record<string, string> = {
          '/member/history': 'Loans & borrowing history',
          '/member/reservations': 'Book Requests',
          '/member/clearances': 'Library clearance',
          '/member/digital-loans': 'Digital loans',
          '/member/account': 'Membership & fees',
          '/member/lists/bookmark': 'Saved collections',
          '/member/lists/basket': 'Reading List',
          '/member/notifications': 'Notifications',
        };
        await expect(
          page
            .getByRole('heading', {
              name: headings[new URL(page.url()).pathname],
              exact: true,
            })
            .first(),
        ).toBeVisible();
      }
      if (!target.endsWith('/login'))
        await expect(page.locator('body')).not.toContainText(
          'Access is restricted',
        );
      const states = [{ state: 'awal', controls: await inventory(page) }];
      const panels = page.locator('main details');
      const total = await panels.count();
      for (let i = 0; i < total; i++) {
        const detail = panels.nth(i);
        const summary = detail.locator(':scope > summary');
        if (!await summary.isVisible() || await detail.getAttribute('open') !== null) continue;
        const name =
          (await summary.innerText()).trim() ||
          (await summary.getAttribute('aria-label')) ||
          'Panel';
        await summary.click();
        try {
          await expect(detail).toHaveAttribute('open', '');
          states.push({ state: name, controls: await inventory(page) });
        } finally {
          if (await detail.getAttribute('open') !== null) await summary.click();
        }
      }
      await info.attach('kontrol-terlihat.json', {
        body: JSON.stringify(states, null, 2),
        contentType: 'application/json',
      });
    },
  );
}

test('UI-151 Member membuka bukti dari notifikasi @navigation @P1', async ({ session }) => {
  const page = await session('Member');
  await page.goto('/member/notifications');
  const receipt = page.getByRole('link', { name: 'Open transaction receipt' }).first();
  await expect(receipt).toBeVisible();
  const href = await receipt.getAttribute('href');
  expect(href).toMatch(/\/receipts\/[^/?#]+$/);
  await receipt.click();
  await expect(page).toHaveURL(new URL(href!, page.url()).href);
  await expect(page.getByRole('heading', { name: 'Transaction receipt' })).toBeVisible();
});
