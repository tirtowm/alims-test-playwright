import { checkout,quickReturn } from './support/circulation';
import { fresh, login } from './support/alims';
import {openStaff,openPortal,withOccupiedLicense,newCatalog,newCopy,newBorrower} from './support/setup';
import {
  test,
  expect,
  fixture,
  writes,
  action,
  button,
  row,
  input,
} from './support/alims';
import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
test('AL-013 UI-149 UI-150 Filter riwayat dan CSV @P0', async ({ session }) => {
  const f = fixture('AL-013'),
    p = await session('Member');
  await openPortal(p,'/member/history','Member');
  await p.getByLabel('From date').fill(f.from);
  await p.getByLabel('To date').fill(f.to);
  await p
    .getByLabel('Status', { exact: true })
    .selectOption({ label: f.status });
  await button(p, 'Apply').click();
  const expected = f.expectedBarcodes.split(',').map((x) => x.trim());
  let history = '';
  do {
    history += '\n' + (await p.locator('main').innerText());
    const next = p
      .getByRole('link', { name: /^(Next|Berikut)/i })
      .filter({ visible: true })
      .first();
    if (!(await next.count())) break;
    await next.click();
  } while (true);
  for (const code of expected) expect(history).toContain(code);
  expect(history).not.toContain(f.otherBarcode);
  await expect(p.locator('main')).not.toContainText(f.otherBarcode);
  const pending = p.waitForEvent('download');
  await action(p, /Download my history/);
  const dl = await pending;
  const csv = await readFile((await dl.path())!, 'utf8');
  const records: Record<string, string>[] = parse(csv, {
    columns: true,
    // Ekspor ALiMS dapat mendahului header dengan periode dan zona waktu.
    from_line: /^\uFEFF?"Filter & download loan history",/.test(csv) ? 2 : 1,
    bom: true,
    delimiter: f.csvDelimiter,
    skip_empty_lines: true,
  });
  expect(records.map((r) => r[f.csvBarcodeColumn]).sort()).toEqual(
    [...expected].sort(),
  );
  for (const record of records)
    expect(record[f.csvStatusColumn]).toBe(f.csvStatus);
  expect(csv).not.toContain(f.otherBarcode);
});
test('AL-014 Batas tanggal WIB @P1', async ({ session }) => {
  const f = fixture('AL-014'),
    p = await session('Member');
  await p.goto('/member/history');
  for (const [end, expected] of [
    [f.from, 'midnight'],
    [f.end366, 'valid'],
    [f.end367, 'invalid'],
  ]) {
    await p.getByLabel('From date').fill(f.from);
    await p.getByLabel('To date').fill(end);
    await button(p, 'Apply').click();
    if (expected === 'invalid')
      await expect(p.locator('main')).toContainText(f.rangeError);
    else {
      await expect(p.locator('main')).toContainText(end);
      if (expected === 'midnight') {
        await expect(p.locator('main')).toContainText(f.afterMidnightBarcode);
        await expect(p.locator('main')).not.toContainText(
          f.beforeMidnightBarcode,
        );
      }
    }
  }
});
test('AL-015 UI-151 UI-152 Notifikasi transaksi @write @P1', async ({
  session,
}) => {
  writes();
  test.setTimeout(240000);
  const p=await session('QaA'),staff=await session('Admin');
  const catalog=await newCatalog(staff,'AL-015');
  const barcode=await newCopy(staff,catalog.title);
  const memberNumber=await newBorrower(staff,'AL-015',p);
  await checkout(staff,memberNumber,barcode);
  await quickReturn(staff,barcode);
  await openPortal(p,'/member/notifications');
  const badge=p.locator('main').getByRole('link',{name:/Notifications/i}).first();
  const f=fixture('AL-015');
  const candidates=p.locator('.notification-row.is-unread').filter({hasText:f.notificationLabel}).filter({has:p.getByRole('link',{name:'Open transaction receipt'})});
  await expect.poll(async()=>{await openPortal(p,'/member/notifications');return candidates.count();},{timeout:100000,intervals:[5000,10000,15000],message:'Menunggu notifikasi checkout QA diterbitkan'}).toBeGreaterThan(0);
  const unread=Number((await badge.innerText()).match(/\d+/)?.[0]??0);
  const receipt=await p.context().newPage();
  let href='';
  do {
    for(const notification of await candidates.all()){
      const link=notification.getByRole('link',{name:'Open transaction receipt'});
      const target=await link.getAttribute('href');
      if(!target) continue;
      await receipt.goto(target);
      if((await receipt.locator('main').innerText()).includes(barcode)){href=target;break;}
    }
    const next=p.getByRole('link',{name:/^Next/});
    if(href || !(await next.count())) break;
    await next.click();
  } while(true);
  await receipt.close();
  expect(href,'Butuh notifikasi checkout fixture yang belum dibaca').toBeTruthy();
  const item=p.locator('.notification-row').filter({has:p.locator('a[href="'+href+'"]')});
  await item.getByRole('link',{name:'Open transaction receipt'}).click();
  await expect(p.locator('main')).toContainText(new URL(href,p.url()).pathname.split('/').pop()!);
  await p.goBack();
  await item.getByRole('button',{name:'Mark as read'}).click();
  await p.reload();
  await expect(item.getByRole('button',{name:'Mark as read'})).toHaveCount(0);
  expect(Number((await badge.innerText()).match(/\d+/)?.[0]??0)).toBe(unread-1);
});
test('AL-018 Hak baca dan pinjam digital @P1', async ({ session }) => {
  const f = fixture('AL-018'),
    p = await session('Member');
  await openPortal(p,'/member/account','Member');
  await expect(p.locator('main')).toContainText(
    /Member-only digital reading\s*Available/i,
  );
  await expect(p.locator('main')).toContainText(
    /Digital borrowing\s*Unavailable/i,
  );
  await p.goto(f.bookPath);
  await action(p, /Read document/);
  await expect(p.locator(f.readerSelector)).toBeVisible();
  await expect(
    button(p, /Start loan|Borrow digital/).filter({ visible: true }),
  ).toHaveCount(0);
});
test('AL-021 UI-154 UI-155 Kartu member dan print @P1', async ({ session }) => {
  const f = fixture('AL-021'),
    p = await session('Member');
  await p.goto('/member');
  const print = p.getByRole('link', { name: 'Print member card', exact: true });
  const href = await print.getAttribute('href');
  expect(href).toBeTruthy();
  await p.goto(href!);
  await p.getByLabel('Paper size').selectOption({ label: 'Letter' });
  await p.getByLabel('Barcode format').selectOption({ label: 'Code 39' });
  await p.getByLabel('Copies per record').fill('2');
  await button(p, 'Update preview').click();
  await expect(p.getByLabel('Copies per record')).toHaveValue('2');
  await expect(p.getByRole('heading',{name:'Member cards'})).toBeVisible();
  await expect(p.getByText(f.memberNumber,{exact:true}).first()).toBeVisible();
  await p.evaluate(() => {
    window.print = () =>
      document.documentElement.setAttribute('data-print-called', 'yes');
  });
  await button(p, 'Print').click();
  await expect(p.locator('html')).toHaveAttribute('data-print-called', 'yes');
});
test('AL-008 Bookmark dan Reading List @write @P1', async ({ session }) => {
  writes();
  const f = fixture('AL-008'),
    p = await session('Member');
  const lists=[['/member/lists/bookmark',f.saveLabel],['/member/lists/basket',f.addListLabel]] as const;
  const item=p.locator(f.listItemSelector).filter({hasText:f.title});
  const initial: boolean[]=[];
  for(const [path] of lists){await p.goto(path);initial.push(await item.count()>0);}
  async function remove(){
    await item.getByRole('button',{name:/Remove/i}).click();
    await p.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(item).toHaveCount(0);
  }
  try {
    for(const [path,label] of lists){
      await p.goto(f.bookPath);
      await action(p,label);
      await p.goto(path);
      await expect(item).toHaveCount(1);
    }
    await p.goto(lists[0][0]);
    await remove();
    await p.reload();
    await expect(item).toHaveCount(0);
    await p.goto(lists[1][0]);
    await expect(item).toHaveCount(1);
  } finally {
    for (const [i,[path,label]] of lists.entries()){
      await p.goto(path);
      const present=await item.count()>0;
      if(initial[i]&&!present){await p.goto(f.bookPath);await action(p,label);}
      if(!initial[i]&&present) await remove();
    }
  }
});
async function readingListItem(p: import('@playwright/test').Page,title:string,bookPath:string){
  await openPortal(p,'/member/lists/basket');
  const box=p.getByRole('checkbox',{name:'Select collection: '+title,exact:true});
  if(!await box.count()){
    await openPortal(p,bookPath);
    await expect(p.getByRole('heading',{name:title,exact:true})).toBeVisible();
    await button(p,'Add to reading list').click();
    await openPortal(p,'/member/lists/basket');
  }
  await expect(box).toHaveCount(1);
  return box;
}
test('AL-010 Reading List ditolak seluruhnya @write @P0', async ({
  session,
}) => {
  writes();
  const f = fixture('AL-010'),
    p = await session('Member');
  await p.goto('/member/reservations');
  const titles = [f.title, f.blockedTitle];
  const admin = await session('Admin');
  const countAtAdmin = async (title: string) => {
    await openStaff(admin,'/staff/reservations');
    await input(admin, 'q').fill(title);
    await button(admin, 'Search').click();
    return row(admin, title).count();
  };
  const baseline = await Promise.all(
    titles.map((t) => p.getByText(t, { exact: true }).count()),
  );
  const adminBaseline = [];
  for (const t of titles) adminBaseline.push(await countAtAdmin(t));
  await p.goto('/member/lists/basket');
  for (const title of [f.title, f.blockedTitle])
    await p
      .locator(f.listItemSelector)
      .filter({ hasText: title })
      .getByRole('checkbox')
      .check();
  await action(p, f.submitListLabel);
  await expect(p.locator('main')).toContainText(f.rejection);
  for (const title of [f.title, f.blockedTitle])
    await expect(p.getByText(title, { exact: true }).first()).toBeVisible();
  await p.goto('/member/reservations');
  for (const [i, title] of titles.entries()) {
    await expect(p.getByText(title, { exact: true })).toHaveCount(baseline[i]);
    expect(await countAtAdmin(title)).toBe(adminBaseline[i]);
  }
});
for (const id of ['AL-009', 'AL-011'])
  test(
    id + ' Permintaan lintas peran @write ' + (id === 'AL-009' ? '@P0' : '@P1'),
    async ({ session }) => {
      writes();
      const f = fixture(id),
        a = await session('QaA'),
        admin = await session('Admin');
      test.setTimeout(180000);
      const catalog=await newCatalog(admin,id);
      const barcode=await newCopy(admin,catalog.title);
      const holder=await newBorrower(admin,id+'-holder');
      const members = id === 'AL-011' ? [a, await session('QaB')] : [a];
      const owners:string[]=[];
      for(const portal of members) owners.push(await newBorrower(admin,id,portal));
      const created: {page: typeof a, id: string}[] = [];
      const requestFor=(page:typeof a)=>page.locator('article.reservation-row').filter({has:page.getByRole('heading',{name:catalog.title,exact:true})});
      async function cancel(entry:{page:typeof a,id:string}){
        const p=entry.page;
        await openPortal(p,'/member/reservations');
        const form=requestFor(p).locator('form').filter({has:p.locator('input[name=reservation_id][value="'+entry.id+'"]')});
        if(await form.count()){
          await form.getByRole('button').click();
          const dialog=p.getByRole('dialog');
          if(await dialog.isVisible()) await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
          await expect(form).toHaveCount(0);
        }
      }
      await checkout(admin,holder,barcode);
      let returned=false;
      try {
        for(const p of members){
          await openPortal(p,'/member/reservations');
          const active=requestFor(p).filter({has:button(p,/Cancel request/i)});
          expect(await active.count(),'Fixture sudah memiliki permintaan aktif untuk '+catalog.title).toBe(0);
          await (await readingListItem(p,catalog.title,catalog.bookPath)).check();
          await button(p,'Request selected titles').click();
          const error=p.getByText('Please review the following',{exact:true});
          if(await error.isVisible()) throw new Error('Pengajuan ditolak: '+await error.locator('..').innerText());
          await openPortal(p,'/member/reservations');
          await expect(active).toHaveCount(1);
          const key=await active.locator('input[name=reservation_id]').inputValue();
          expect(key).toMatch(/^\d+$/);
          created.push({page:p,id:key});
        }
        await quickReturn(admin,barcode);returned=true;
        if(id==='AL-011'){
          await openStaff(admin,'/staff/reservations?q='+encodeURIComponent(catalog.title));
          await expect(row(admin,catalog.title).filter({hasText:owners[0]})).toContainText('Awaiting staff preparation');
          await expect(row(admin,catalog.title).filter({hasText:owners[1]})).toContainText('Waiting in queue');
          await cancel(created[0]);
        }
        await openStaff(admin,'/staff/reservations');
        await input(admin,'q').fill(catalog.title);
        await button(admin,'Search').click();
        const request=row(admin,catalog.title).filter({hasText:owners[owners.length-1]}).filter({hasText:/Awaiting staff preparation|Ready for collection/});
        await expect(request).toHaveCount(1);
        if(id==='AL-011') await expect(row(admin,catalog.title).filter({hasText:owners[0]})).toContainText('Cancelled');
        await request.getByRole('button',{name:'Mark ready for collection',exact:true}).click();
        const owner=members[members.length-1];
        await openPortal(owner,'/member/reservations');
        await expect(requestFor(owner).filter({has:button(owner,/Cancel request/i)})).toContainText(f.expectedRequestState);
      } finally {
        try{for(const entry of created) await cancel(entry);}finally{if(!returned) await quickReturn(admin,barcode);}
      }
    },
  );
test('AL-019 Pinjaman lisensi tunggal @write @P1', async ({ session }) => {
  writes();
  test.setTimeout(240000);
  const secondMember = await session('QaB');
  await withOccupiedLicense('AL-019', await session('Admin'), await session('Reviewer'),
    await session('Approver'), await session('QaA'), secondMember, async (releaseFirstLoan, secondLoan) => {
      await releaseFirstLoan();
      await secondMember.reload();
      await expect(secondLoan).toContainText('Ready to start');
    });
});
test('AL-017 Bebas pustaka dua member @write @P1', async ({ session }) => {
  writes();
  test.setTimeout(180000);
  const f = fixture('AL-017'),
    admin = await session('Approver');
  for (const [role, baseReason, decision, state] of [
    ['QaA', f.purposeA, f.correctionLabel, 'Needs correction'],
    ['QaB', f.purposeB, f.issueLabel, 'Issued'],
  ] as const) {
    const p = await session(role);
    const reason=fresh(baseReason.replace('[Playwright] ',''));
    await newBorrower(await session('Admin'),'AL-017',p);
    await openPortal(p,'/member/clearances');
    await p.getByLabel('Purpose of request').fill(reason);
    await action(p, 'Submit request');
    await expect(p.locator('main'),'Prasyarat bebas pustaka: surat lama masih berlaku').not.toContainText('You already have an unexpired letter');
    await admin.goto('/staff/clearances');
    if(new URL(admin.url()).pathname.endsWith('/login')){await login(admin,'Approver');await admin.goto('/staff/clearances');}
    await row(admin, reason).getByRole('link').first().click();
    if (decision === f.issueLabel && await button(admin, 'Confirm review').isVisible()) {
      const request = new URL(admin.url()).pathname;
      const reviewer = await session('Reviewer');
      await reviewer.goto(request);
      await action(reviewer, 'Confirm review');
      await admin.goto(request);
    }
    if(decision===f.correctionLabel) await admin.locator('form').filter({has:button(admin,decision)}).locator('[name=reason]').fill(reason);
    await action(admin, decision);
    await openPortal(p,'/member/clearances');
    await expect(row(p, reason)).toContainText(state);
  }
});
