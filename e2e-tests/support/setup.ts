import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  expect,
  fresh,
  fixture,
  button,
  row,
  action,
  input,
  login,
} from './alims';
// Filament identifies the active wizard fields by their schema key.
export const field = (p: import('@playwright/test').Page, key: string) =>
  p.locator('[id$=".' + key + '"]:visible');

export async function selectRecord(
  p: import('@playwright/test').Page,
  key: string,
  label: string,
) {
  const control = field(p, key);
  await expect(control,'Field '+key+' harus tampil sebelum memilih '+label).toBeVisible({timeout:10000});
  if (await control.evaluate((el) => el.tagName === 'SELECT')) {
    await control.selectOption({ label });
    return;
  }
  const search = p.locator('input[role=combobox][aria-expanded=true]:visible');
  const option = p.getByRole('option', { name: label, exact: true });
  await expect(async () => {
    if (!(await search.isVisible())) await control.click();
    if (!(await option.isVisible()))
      await search.fill(label, { timeout: 2500 });
    await option.click({ timeout: 5000 });
    await expect(control).toContainText(label);
  }).toPass({ timeout: 20000 });
}

export async function saveCatalog(
  p: Page,
  title: string,
  visibility: 'Draft' | 'Published',
  details?: {isbn:string; author:string; materialType:string},
) {
  await openStaff(p,'/admin/bibliographies/create');
  const tabs = p.getByRole('tab');
  async function restoreSession() {
    if (!new URL(p.url()).pathname.endsWith('/login')) return false;
    await login(p, 'Admin');
    await openStaff(p,'/admin/bibliographies/create');
    return true;
  }
  await restoreSession();
  if ((await tabs.count()) >= 10) {
    const qaTabs = p
      .locator('.catalog-browser-tab')
      .filter({ has: p.getByRole('tab', { name: /^\[Playwright\] / }) })
;
    const completed=qaTabs.filter({has:p.locator('[aria-label="Saved"]')});
    // Closed QA drafts remain available under Closed tabs.
    const saved=(await completed.count()?completed:qaTabs).first();
    await expect(
      saved,
      'Tutup satu tab katalog QA',
    ).toBeVisible();
    await saved.getByRole('button', { name: /Close catalog tab/ }).click();
    try {
      await expect(tabs).toHaveCount(9);
    } catch (error) {
      if (!(await restoreSession())) throw error;
      if ((await tabs.count()) >= 10) {
        await saved.getByRole('button', { name: /Close catalog tab/ }).click();
        await expect(tabs).toHaveCount(9);
      }
    }
  }
  await button(p, 'Add new tab').click();
  await expect(field(p, 'title')).toHaveValue('');
  const draftId = await p.getByRole('tab', { selected: true }).getAttribute('id');
  await field(p, 'title').fill(title);
  async function describeBook() {
    if(details){
      await field(p,'isbn_issn').fill(details.isbn);
      await field(p,'responsibility').fill(details.author);
    }
    await selectRecord(p, 'material_type_id', details?.materialType ?? 'Book');
    await selectRecord(p, 'language_code', 'Indonesian');
    await field(p, 'visibility').selectOption({ label: visibility });
  }
  try {
    await describeBook();
  } catch (error) {
    if (
      !(await p.getByRole('heading', { name: 'Session expired' }).isVisible())
    )
      throw error;
    await login(p, 'Admin');
    await openStaff(p,'/admin/bibliographies/create');
    if (!draftId) throw error;
    await p.locator('#' + draftId).click({ timeout: 10000 });
    const restoredTitle = await field(p,'title').inputValue();
    if (restoredTitle && restoredTitle !== title) throw Error('Judul draf QA telah berubah');
    await field(p,'title').fill(title);
    await describeBook();
  }
  const save = button(p, 'Save this catalog');
  const reopen = p.getByRole('link', { name: 'Reopen saved drafts' });
  try {
    await save.click({ timeout: 10000 });
  await expect(
    p
      .getByRole('tabpanel', { name: title, exact: true })
      .getByRole('heading', { name: 'Catalog record saved' }),
  ).toBeVisible();
  } catch (error) {
    if (!draftId || !(await reopen.isVisible())) throw error;
    await reopen.click();
    await p.locator('#' + draftId).click();
    if(await p.getByRole('tabpanel',{name:title,exact:true}).getByRole('heading',{name:'Catalog record saved'}).isVisible())return;
    const titleField = field(p, 'title');
    const savedTitle = await titleField.inputValue();
    if (savedTitle && savedTitle !== title) throw Error('Judul draf telah berubah');
    await titleField.fill(title);
    await describeBook();
    await save.click({ timeout: 10000 });
  await expect(
    p
      .getByRole('tabpanel', { name: title, exact: true })
      .getByRole('heading', { name: 'Catalog record saved' }),
  ).toBeVisible();
  }

}
export async function newCatalog(p: Page, id: string) {
  const title = fresh(id);
  await saveCatalog(p, title, 'Published');
  await p.goto('/catalog');
  const search = p.locator('#catalog-search');
  await search.fill(title);
  await search.press('Enter');
  const link = p.getByRole('link', { name: title, exact: true }).first();
  await expect(link).toBeVisible();
  const bookPath = await link.getAttribute('href');
  if (!bookPath) throw Error(title);
  return { title, bookPath };
}
export async function openStaff(p: Page, path: string) {
  const open = () => p.goto(path, { waitUntil: 'domcontentloaded' });
  try {
    await open();
  } catch (e) {
    if (!/ERR_ABORTED|interrupted by another navigation/.test(String(e)))
      throw e;
    await open();
  }
  if (new URL(p.url()).pathname.endsWith('/login')) {
    await login(p, 'Admin');
    await open();
  }
  await expect(p).toHaveURL((u) => u.pathname === path.split('?')[0]);
}
export async function newCopy(p: Page, title: string) {
  const code = 'PW-' + fresh('copy').slice(-8);
  async function prepareCopy(){
  await openStaff(p, '/admin/items');
  await button(p, 'Add copy').click({timeout:10000});
  await expect(field(p,'barcode')).toBeEditable();
  await field(p, 'barcode').fill(code);
  await selectRecord(p, 'bibliography_id', title);
  await button(p, 'Next').last().click();
  await selectRecord(p, 'location_id', fixture('AL-038').location);
  await button(p, 'Next').last().click();
  }
  try{await prepareCopy();}catch(error){
    if(!new URL(p.url()).pathname.endsWith('/login'))throw error;
    await prepareCopy();
  }
  const create = button(p, fixture('AL-038').copySaveLabel);
  await create.click();
  await expect(create).toBeHidden();
  return code;
}
export async function newDigitalFile(p: Page, label: string, title: string) {
  const f = fixture('AL-039');
  async function prepareFile(){
  await openStaff(p,'/admin/digital-assets');
  await button(p,'Add digital file').or(p.getByRole('link',{name:'Add digital file',exact:true})).click({timeout:10000});
  await selectRecord(p, 'bibliography_id', title);
  await field(p, 'title_en').fill(label);
  await field(p, 'title_id').fill(label);
  await button(p, 'Next').last().click();
  await p.locator('input[type=file]').setInputFiles(f.pdfPath);
  await expect(
    p.locator(
      '.filepond--item[data-filepond-item-state="processing-complete"]',
    ),
  ).toHaveCount(1);
  await button(p, 'Next').last().click();
  await field(p, 'access').selectOption({
    label: f.accessLevel === 'Member' ? 'Members' : f.accessLevel,
  });
  await field(p, 'rights_note').fill(
    '[Playwright] PDF sintetis untuk pengujian pada dev.',
  );
  }
  try{await prepareFile();}catch(error){
    if(!new URL(p.url()).pathname.endsWith('/login'))throw error;
    await prepareFile();
  }
  await button(p, f.assetSaveLabel).click();
  await expect(button(p, f.assetSaveLabel)).toBeHidden();
  await p.goto('/admin/digital-assets?search=' + encodeURIComponent(label));
  const asset = row(p, label);
  await expect(asset).toHaveCount(1);
  await asset.getByRole('button', { name: 'More' }).click();
  await p
    .getByText('Approve file for distribution', { exact: true })
    .filter({ visible: true })
    .click();
  await button(p, 'Confirm').click();
  await expect(asset).toContainText('Manually reviewed');
}

const qaAccounts = new WeakMap<
  Page,
  { identifier: string; password: string }
>();
export async function openPortal(page: Page, path: string, role?:'Member'|'MemberB') {
  await page.goto(path);
  if (!new URL(page.url()).pathname.endsWith('/login')) return;
  const account = qaAccounts.get(page);
  if (!account){
    if(!role)throw Error('Sesi QA tidak tersedia');
    await login(page,role);await page.goto(path);return;
  }
  await page.goto('/member/login');
  await page.locator('[name=identifier]').fill(account.identifier);
  await page.getByLabel('Password').fill(account.password);
  await button(page, /Sign in/).click();
  await expect(page).toHaveURL((u) => u.pathname === '/member');
  await page.goto(path);
}
export async function newBorrower(
  p: Page,
  id: string,
  portal?: Page,
  memberType = fixture('AL-042').testMemberType,
) {
  const name = fresh(id + ' Member');
  const suffix = name.slice(-8),
    number = 'PW-' + id + '-' + suffix;
  const f: Record<string, string> = { ...fixture('AL-036'), memberType };
  async function prepareMember(){
  await openStaff(p, '/admin/members');
  await action(p, 'Add member');
  const option=p.getByText('Create a new APU SSO account',{exact:true});
  try{await expect(option).toBeVisible({timeout:5000});}catch(error){
    if(!new URL(p.url()).pathname.endsWith('/login'))throw error;
    await openStaff(p,'/admin/members');await action(p,'Add member');
  }
  await option.click();
  await expect(field(p, 'display_name')).toBeEditable();
  await field(p, 'display_name').fill(name);
  await field(p, 'member_number').fill(number);
  await field(p, 'email').fill(
    f.newMemberEmail.replace('@', '+' + suffix + '@'),
  );
  await field(p, 'joined_on').fill(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
      new Date(),
    ),
  );
  await selectRecord(p, 'member_type_id', f.memberType);
  }
  try{await prepareMember();}catch(error){
    if(!new URL(p.url()).pathname.endsWith('/login'))throw error;
    await prepareMember();
  }
  await Promise.all([p.waitForResponse(r=>r.request().method()==='POST' && /^\/livewire(?:-[^/]+)?\/update$/.test(new URL(r.url()).pathname)),button(p,'Create').click()]);
  await openStaff(p, '/admin/members?search=' + number);
  const member = row(p, number);
  await expect(member).toHaveCount(1);
  await expect(member).toContainText('Active');
  if (portal) {
    const link = member
      .locator('a')
      .filter({ hasText: 'Open account activation' });
    const url = new URL((await link.getAttribute('href'))!);
    if (url.origin !== 'https://sso.dev.apu')
      throw Error('Origin aktivasi bukan SSO dev.');
    const password = randomUUID() + 'aA3!';
    await portal.goto(url.href);
    await portal.locator('[name=password]').fill(password);
    await portal.locator('[name=password_confirmation]').fill(password);
    await button(portal, 'Activate account').click();
    await portal.goto('/member/login');
    await portal
      .locator('[name=identifier]')
      .fill(f.newMemberEmail.replace('@', '+' + suffix + '@'));
    await portal.getByLabel('Password').fill(password);
    await button(portal, /Sign in/).click();
    await expect(portal).toHaveURL((u) => u.pathname === '/member');
    await expect(portal.locator('main')).toContainText(number);
    qaAccounts.set(portal, {
      identifier: f.newMemberEmail.replace('@', '+' + suffix + '@'),
      password,
    });
  }
  return number;
}

export async function withOccupiedLicense(
  id: string,
  p: Page,
  reviewer: Page,
  approver: Page,
  a: Page,
  b: Page,
  verifyHandoff?: (releaseFirstLoan: () => Promise<void>, secondLoan: ReturnType<typeof row>) => Promise<void>,
) {
  const f = fixture('AL-040'),
    name = fresh(id + ' Lisensi');
  for (const portal of [a, b])
    await newBorrower(p, id, portal, '[DEMO UAT] Member');
  const catalog = await newCatalog(p, id);
  const assetTitle = fresh(id + ' Digital file');
  await newDigitalFile(p, assetTitle, catalog.title);
  await p.goto('/staff/digital-agreements');
  await action(p, 'New proposal');
  const assets = input(p, 'digital_asset_id');
  expect(
    await assets.locator('option').allTextContents(),
    'Aset lisensi fixture harus tersedia',
  ).toContain(assetTitle);
  await assets.selectOption({ label: assetTitle });
  await input(p, 'name').fill(name);
  await input(p, 'seats').fill('1');
  await input(p, 'starts_on').fill(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
      new Date(),
    ),
  );
  await input(p, 'ends_on').fill(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
      new Date(Date.now() + 7 * 86400000),
    ),
  );
  await input(p, 'provider').fill(f.provider);
  await input(p, 'rights_reference').fill(name);
  await button(p, 'Submit for review').click();
  const decision = async (
    officer: import('@playwright/test').Page,
    operation: string,
  ) => {
    await officer.goto('/staff/digital-agreements');
    await row(officer, name)
      .getByRole('button', { name: 'Review proposal' })
      .click();
    const dialog = officer.getByRole('dialog');
    await dialog.locator('[name=operation]').selectOption(operation);
    await dialog.locator('[name=reason]').fill(name);
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  };
  await decision(reviewer, 'review');
  await decision(approver, 'approve');
  await p.reload();
  await expect(row(p, name)).toContainText(f.activeStatus);

  const loans = (portal: Page) => row(portal, assetTitle);
  async function request(portal: Page) {
    await openPortal(portal, '/digital-library');
    const book = portal
      .locator('article')
      .filter({
        has: portal.getByRole('heading', { name: assetTitle, exact: true }),
      });
    await book.getByRole('button', { name: f.borrowDigitalLabel }).click();
    await openPortal(portal, '/member/digital-loans');
  }
  async function finish(portal: Page, verb: RegExp) {
    const control = loans(portal).getByRole('button', { name: verb });
    await control.click();
    const confirm = portal
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirm', exact: true });
    if (await confirm.isVisible()) await confirm.click();
  }
  try {
    await request(a);
    await finish(a, /Start/i);
    await expect(loans(a)).toContainText('On loan');
    await request(b);
    await expect(loans(b)).toContainText('Waiting for a license');
    if (verifyHandoff) await verifyHandoff(() => finish(a, /Return/i), loans(b));
  } finally {
    async function clearLoan(portal: Page) {
      await openPortal(portal, '/member/digital-loans');
      for (const verb of [/Return/i, /Cancel/i])
        if (await loans(portal).getByRole('button', { name: verb }).isVisible())
          await finish(portal, verb);
    }
    try {
      // Remove the waiting request before releasing the occupied seat.
      try { await clearLoan(b); } finally { await clearLoan(a); }
    } finally {
      await decision(approver, 'withdraw');
      await expect(row(approver, name)).toContainText('Withdrawn');
    }
  }
}
