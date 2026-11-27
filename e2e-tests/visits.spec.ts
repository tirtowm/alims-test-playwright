import { openStaff } from './support/setup';
import { test, expect, fixture, writes, fresh, button, login } from './support/alims';
for (const source of ['publik', 'staf']) {
  for (const category of ['Member', 'Guest'] as const) {
    const id =
      source === 'publik'
        ? 'AL-022 AL-041 UI-145'
        : category === 'Member'
          ? 'AL-043'
          : 'AL-044';
    test(
      id + ' ' + source + ' mencatat ' + category + ' @write @P1',
      async ({ session }, info) => {
        writes();
        const f = fixture(id.split(' ')[0]),
          staff = await session('Admin');
        const guest = fresh('Tamu'),
          isMember = category === 'Member';
        const purpose = source === 'publik' ? 'Reading' : fresh('Kunjungan');
        const identity = isMember ? f.memberNumber : guest;
        async function matchingRows() {
          await openStaff(staff,'/staff/activity/visits');
          const filter = staff
            .locator('form')
            .filter({ has: button(staff, 'Apply filters') });
          const applyFilters = async () => {
          await filter.locator('[name=search]').fill(identity);
          await filter
            .locator('[name=visitor_type]')
            .selectOption(category.toLowerCase());
          await filter.getByRole('button', { name: 'Apply filters' }).click();
          };
          await applyFilters();
          if (new URL(staff.url()).pathname.endsWith('/login')) {
            await login(staff,'Admin');
            await staff.goto('/staff/activity/visits');
            await applyFilters();
          }
          await expect(staff).toHaveURL(url => url.pathname === '/staff/activity/visits' && url.searchParams.get('search') === identity);
          await expect(staff.getByRole('heading', {name:/Recorded entries/})).toBeVisible();
          const rows = staff
            .getByRole('row')
            .filter({ hasText: identity })
            .filter({ hasText: purpose })
            .filter({ hasText: f.location });
          const entries: { id: string; text: string; time: string }[] = [];
          do {
            entries.push(
              ...(await rows.evaluateAll((nodes) =>
                nodes.map((node) => ({
                  id:
                    node
                      .querySelector('form[action$="/void"]')
                      ?.getAttribute('action') || node.textContent!.trim(),
                  text: (node as HTMLElement).innerText,
                  time: node.querySelector('td')?.innerText.trim() || '',
                })),
              )),
            );
            const next = staff
              .getByRole('link', { name: /^Next/i })
              .filter({ visible: true })
              .first();
            if (!(await next.count())) break;
            await next.click();
          } while (true);
          return entries;
        }
        const before = await matchingRows();
        const page = source === 'publik' ? await session('Publik') : staff;
        if(source==='publik') await page.goto('/visitor-register');
        else await openStaff(page,'/staff/activity/visits');
        const submit = button(
          page,
          source === 'publik' ? /Record visit/ : /Record entry/,
        );
        const form = page.locator('form').filter({ has: submit });
        if (source === 'publik')
          await form.getByLabel(category, { exact: true }).check();
        else
          await form
            .locator('select[name=visitor_type]')
            .selectOption(category.toLowerCase());
        if (isMember && source === 'staf') {
          await form.getByRole('combobox', { name: /member/i }).fill(identity);
          await form.getByRole('option').filter({ hasText: identity }).click();
        } else
          await form
            .locator(
              isMember
                ? '[name=member_number]:visible'
                : '[name=visitor_name]:visible',
            )
            .fill(identity);
        if (source === 'publik') {
          await form.getByLabel('Reading', { exact: true }).check();
          await submit.click();
          await expect(form.locator('[name=location_id]:invalid')).toHaveCount(
            1,
          );
          expect(await matchingRows()).toHaveLength(before.length);
        } else await form.locator('[name=purpose]').fill(purpose);
        await form
          .locator('[name=location_id]')
          .selectOption({ label: f.location });
        const saved = page.waitForResponse(
          (r) =>
            r.request().method() === 'POST' &&
            new URL(r.url()).pathname ===
              (source === 'publik'
                ? '/visitor-register'
                : '/staff/activity/visits'),
        );
        const started = Date.now();
        await submit.click();
        expect((await saved).status()).toBeLessThan(400);
        const after = await matchingRows();
        expect(after).toHaveLength(before.length + 1);
        const added = after.filter(
          (entry) => !before.some((old) => old.id === entry.id),
        );
        expect(added).toHaveLength(1);
        await info.attach('bukti-kunjungan.json', {
          body: JSON.stringify({ source, category, identity, purpose, location:f.location,
            before:before.length, after:after.length, id:added[0].id, time:added[0].time }),
          contentType:'application/json',
        });
        expect(added[0].text).toContain(category);
        const timestamp = Date.parse(added[0].time.replace('WIB', 'GMT+0700'));
        expect(timestamp).toBeGreaterThanOrEqual(
          Math.floor(started / 60000) * 60000,
        );
        expect(timestamp).toBeLessThanOrEqual(Date.now());
      },
    );
  }
}
