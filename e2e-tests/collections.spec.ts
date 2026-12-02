import { openPortal,openStaff,saveCatalog } from './support/setup';
import {
  test,
  expect,
  fixture,
  writes,
  fresh,
  action,
  row,
  button,
  input,
} from './support/alims';
import { errors, type Locator } from '@playwright/test';
// Filament memakai select native dan combobox pencarian pada formulir yang berbeda.
async function choose(field: Locator, label: string) {
  if (await field.evaluate((el) => el.tagName === 'SELECT'))
    await field.selectOption({ label });
  else {
    await field.click();
    await field
      .page()
      .getByRole('option', { name: label, exact: true })
      .click();
  }
}
import {withOccupiedLicense,field,selectRecord,newCatalog,newCopy,newDigitalFile} from './support/setup';
test('AL-036 Buat member @write @P0', async ({ session }) => {
  writes();
  const f = fixture('AL-036'), p = await session('Admin'), name = fresh('Member');
  const suffix = name.slice(-8), number = f.newMemberNumber + '-' + suffix;
  await p.goto('/admin/members');
  await action(p, 'Add member');
  await p.getByText('Create a new APU SSO account', {exact:true}).click();
  await expect(field(p,'display_name')).toBeEditable();
  await field(p,'display_name').fill(name);
  await field(p,'member_number').fill(number);
  await field(p,'email').fill(f.newMemberEmail.replace('@','+'+suffix+'@'));
  await field(p,'joined_on').fill(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta'}).format(new Date()));
  await selectRecord(p,'member_type_id',f.memberType);
  await button(p,'Create').click();
  await expect(field(p,'display_name')).toBeHidden();
  await p.goto('/admin/members?search=' + number);
  const member = row(p,number);
  await expect(member).toHaveCount(1);
  for(const value of [name, f.memberType, 'Active']) await expect(member).toContainText(value);
});

test('AL-037 Buat dan terbitkan katalog @write @P0', async ({ session }) => {
  writes();
  const f = fixture('AL-037'), p = await session('Admin'), title = fresh('Katalog');
  await saveCatalog(p,title,'Published',{isbn:f.newISBN,author:f.author,materialType:f.materialType});
  const pub = await session('Publik');
  await pub.goto('/catalog');
  await pub.locator('#catalog-search').fill(title);
  await pub.locator('#catalog-search').press('Enter');
  await pub.getByRole('link',{name:title,exact:true}).click();
  await expect(pub.locator('main')).toContainText(f.newISBN);
});

test('AL-038 Buat dua copies dan tolak barcode ganda @write @P0', async ({session}) => {
  writes();
  const f=fixture('AL-038'), p=await session('Admin');
  const suffix=fresh('copy').slice(-8);
  const codes=[f.newBarcode1+'-'+suffix, f.newBarcode2+'-'+suffix];
  await p.goto('/admin/items');
  for(const [index, code] of [...codes,codes[0]].entries()){
    await button(p,'Add copy').click();
    await field(p,'barcode').fill(code);
    await selectRecord(p,'bibliography_id',f.title);
    await button(p,'Next').last().click();
    await selectRecord(p,'location_id',f.location);
    await button(p,'Next').last().click();
    const create=button(p,f.copySaveLabel);
    await create.click();
    if(index<2) await expect(create).toBeHidden();
    else {
      await expect(p.getByText(f.duplicateError,{exact:true})).toBeAttached();
      await p.getByRole('button',{name:/Identification/}).click();
      await expect(p.getByText(f.duplicateError,{exact:true})).toBeVisible();
    }
  }
  await p.goto(f.bookPath);
  for(const code of codes) await expect(p.locator('.availability-row').filter({hasText:code})).toHaveCount(1);
});
test('AL-039 Tambah digital file @write @P1', async ({ session }) => {
  writes();
  const f = fixture('AL-039'),
    p = await session('Admin'),
    label = fresh('PDF');
  await newDigitalFile(p,label,f.title);
  const member = await session('Member');
  await openPortal(member,f.bookPath,'Member');
  const readerLink=member.getByRole('link').filter({hasText:label});
  await expect(readerLink).toBeVisible();await readerLink.click();
  await expect(member.getByRole('heading',{name:label,exact:true})).toBeVisible();
  await expect(member.locator(f.readerSelector)).toBeVisible();
});
test('AL-040 Atur lisensi dan kapasitas @write @P1', async ({ session }) => {
  writes();
  test.setTimeout(240000);
  await withOccupiedLicense('AL-040',await session('Admin'),await session('Reviewer'),await session('Approver'),await session('QaA'),await session('QaB'));
});
test('AL-024 Master lokasi @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-024'),
    p = await session('Admin'),
    name = fresh('Lokasi');
  await p.goto('/admin/locations');
  await action(p, f.addLocationLabel);
  const field = (key: string) => p.locator('[id$=".' + key + '"]:visible');
  const code = 'PW' + name.slice(-8);
  await button(p,'Create').click();
  await field('code').fill(code);
  await field('label_en').fill(name);
  await field('label_id').fill(name);
  await button(p,'Create').click();
  await expect(field('code')).toBeHidden();
  const openCopy = async () => {
    await p.goto(f.copyEditPath);
    await row(p,f.barcode).getByRole('button',{name:'Edit',exact:true}).click();
    await expect(field('barcode')).toHaveValue(f.barcode);
    await button(p,'Next').last().click();
  };
  const setLocation = async (label:string) => {
    await field('location_id').click();
    await p.getByRole('combobox',{name:/Location.*Search/}).fill(label);
    await p.getByRole('option',{name:label,exact:true}).click();
    await button(p,'Next').last().click();
    const save = button(p,/^Save( changes)?$/);
    await save.click();
    await expect(save).toBeHidden();
  };
  await openCopy();
  const original = (await field('location_id').innerText()).trim();
  try {
    await setLocation(name);
    await p.goto(f.bookPath);
    await expect(p.locator('.availability-row').filter({hasText:f.barcode})).toContainText(name);
  } finally {
    await openCopy();
    await setLocation(original);
    await p.goto('/admin/locations?search='+encodeURIComponent(name));
    await row(p,code).getByRole('button',{name:'Edit'}).click();
    if(await field('active').getAttribute('aria-checked')==='true') await field('active').click();
    await button(p,f.saveLabel).click();
    await expect(row(p,code)).toContainText('Inactive');
  }
});
test('AL-025 Stocktake scan valid, ulang dan asing @write @P2', async ({
  session,
}) => {
  writes();
  const f = fixture('AL-025'),
    p = await session('Admin');
  await p.goto(f.stocktakePath);
  for (const code of [f.barcode, f.barcode, f.unknownBarcode]) {
    await input(p, 'barcode').fill(code);
    await action(p, f.scanLabel);
  }
  await expect(p.locator('main')).toContainText(f.unknownMessage);
  let copies = 0;
  do {
    copies += await row(p,f.barcode).count();
    const next=p.getByRole('link',{name:/^Next/});
    if(!(await next.count())) break;
    await next.click();
  } while(true);
  expect(copies).toBe(1);
});
test('AL-026 Validasi workbook dan impor ulang @write @P2', async ({
  session,
}) => {
  writes();
  test.setTimeout(360000);
  const f = fixture('AL-026'),
    p = await session('Admin');
  for (let i = 0; i < 2; i++) {
    await p.goto('/staff/excel-import');
    const form = p.locator('form:has(input[name=kind][value=copies])');
    await form.locator('input[type=file]').setInputFiles(f.importFile);
    await form.evaluate((el: HTMLFormElement)=>el.requestSubmit());
    await p.waitForURL(/\/staff\/excel-import\/\d+/);
    // ALiMS refreshes the progress page until the worker has finished.
    const job=new URL(p.url()).pathname;
    const result = p.locator('main').filter({ hasText: f.importError });
    try {
      await result.waitFor({ state: 'visible', timeout: 120000 });
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      // Recover once if the progress page stopped updating or the session expired.
      await openStaff(p, job);
      await expect(p.locator('main')).toContainText(f.importError, { timeout: 30000 });
    }
    if (f.importMode === 'partial') await action(p, f.confirmImportLabel);
  }
  await p.goto('/admin/items?search='+encodeURIComponent(f.newBarcode1));
  await expect(p.getByText('Search: '+f.newBarcode1,{exact:true})).toBeVisible();
  await expect(row(p, f.newBarcode1)).toHaveCount(
    f.importMode === 'partial' ? 1 : 0,
  );
});
test('AL-027 Antrean label dan barcode @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-027'),
    p = await session('Admin');
  for (const [resource, label, path] of [
    ['/admin/bibliographies', f.queueLabelsAction, '/print/labels?queue=1'],
    ['/admin/items', f.queueBarcodeAction, '/print/items?queue=1'],
  ]) {
    await p.goto(path);
    const remove = p.getByRole('button',{name:'Remove from queue: [Playwright] '+f.barcode,exact:true});
    const alreadyQueued=await remove.count();
    await p.goto(resource+'?search='+encodeURIComponent(f.barcode));
    const record=row(p,'[Playwright] '+f.barcode).filter({has:button(p,'Edit')});
    await record.getByRole('checkbox').check();
    await action(p,label);
    await expect(record.getByRole('checkbox')).not.toBeChecked();
    await p.goto(path);
    await expect(remove).toHaveCount(1);
    if(!alreadyQueued){
      await remove.click();
      await p.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();
      await expect(remove).toHaveCount(0);
    }
  }
});
test('AL-028 Audit perubahan lokasi @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-028'),
    p = await session('Admin'),
    name = fresh('Audit lokasi');
  const searchLocations = async (search: string) => {
    const path = new URL(f.locationEditPath, 'https://alims.dev.apu');
    path.searchParams.set('search', search);
    await p.goto(path.pathname + path.search);
  };
  await searchLocations('[Playwright]');
  const firstEdit = row(p, '[Playwright]').getByRole('button', { name: 'Edit', exact: true }).first();
  await expect(firstEdit, 'Hasil pencarian [Playwright] harus memiliki tombol Edit').toBeVisible();
  await firstEdit.click();
  const codeField = p.locator('[id$=".code"]:visible');
  const code = await codeField.inputValue();
  expect(code.trim()).not.toBe('');
  const field = p.locator('[id$=".label_en"]:visible');
  const original = await field.inputValue();
  expect(original).toMatch(/^\[Playwright\]/);
  try {
    await field.fill(name);
    await action(p, f.saveLabel);
    await expect(field).toBeHidden();
    await p.goto('/staff/audit');
    const event = row(p, name).filter({ has: p.getByRole('cell', { name: 'Record updated', exact: true }) });
    await expect(event).toHaveCount(1);
    await expect(event.getByRole('cell', { name: f.staffName, exact: true })).toBeVisible();
  } finally {
    await searchLocations(name);
    const selected = row(p, name);
    await expect(selected).toHaveCount(1);
    await selected.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(codeField).toHaveValue(code);
    await expect(field).toHaveValue(name);
    await field.fill(original);
    await action(p, f.saveLabel);
    await expect(field).toBeHidden();
    await searchLocations(original);
    const restored = row(p, original).filter({ hasText: code });
    await expect(restored).toHaveCount(1);
    await restored.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(codeField).toHaveValue(code);
    await expect(field).toHaveValue(original);
  }
});
test('AL-029 Terima edisi serial @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-029'),
    p = await session('Admin');
  await p.goto(f.subscriptionPath);
  const volume = fresh('AL-029');
  await button(p,'Add an issue').click();
  const dialog=p.getByRole('dialog',{name:'Add an issue'});
  await dialog.locator('[name=volume]').fill(volume);
  await dialog.locator('[name=number]').fill('1');
  await dialog.locator('[name=expected_on]').fill(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta'}).format(new Date()));
  await dialog.locator('[name=expected_copies]').fill('1');
  await dialog.locator('[name=reason]').fill(volume);
  await dialog.getByRole('button',{name:'Save changes'}).click();
  const issue=p.locator('article.serial-issue').filter({has:p.getByRole('heading',{name:'Volume '+volume+' · Issue number 1',exact:true})});
  async function findIssuePage() {
    const visited = new Set<string>();
    while (!(await issue.count())) {
      const next = p.locator('a[rel="next"]:visible').first();
      if (!(await next.count()) || visited.has(p.url())) break;
      visited.add(p.url());
      await next.click();
    }
    await expect(issue).toHaveCount(1);
  }
  await findIssuePage();
  await expect(issue.getByText('Awaiting receipt',{exact:true}).filter({visible:true})).toBeVisible();
  await issue.getByRole('button',{name:f.receiveLabel,exact:true}).click();
  const form = issue.locator('form[action$="/receive"]');
  await form.locator('[name=notes]').fill(fresh('Penerimaan serial'));
  await form.getByRole('button',{name:f.receiveLabel}).click();
  await p.reload();
  await findIssuePage();
  await expect(issue).toContainText('1 / 1');
});
test('AL-030 Catat pengadaan @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-030'),
    p = await session('Admin'),
    ref = fresh('Pengadaan');
  const catalog=await newCatalog(p,'AL-030');
  const code=await newCopy(p,catalog.title);
  await p.goto('/admin/items?search='+encodeURIComponent(code));
  await expect(row(p,code).filter({has:button(p,'Edit')}),'Pengadaan memerlukan barcode eksemplar yang sudah dikatalogkan').toHaveCount(1);
  await openStaff(p,'/staff/activity/acquisitions');
  const form = p.locator('form').filter({ has: button(p, 'Record entry') });
  await form.locator('[name=barcodes]').fill(code);
  await form.locator('[name=method]').selectOption({ label: f.method });
  await form.locator('[name=supplier_name]').fill(f.supplier);
  await form.locator('[name=order_reference]').fill(ref);
  await form.getByRole('button', { name: 'Record entry' }).click();
  await openStaff(p,'/staff/activity/acquisitions');
  await expect(row(p, ref)).toContainText(f.supplier);
});
test('AL-031 Moderasi komentar @write @P2', async ({ session }) => {
  writes();
  const f = fixture('AL-031'),
    m = await session('Member'),
    pub = await session('Publik'),
    p = await session('Admin'),
    comment = fresh('Komentar');
  await m.goto(f.bookPath);
  await m.getByLabel(f.commentLabel).fill(comment);
  await action(m, f.submitCommentLabel);
  await pub.goto(f.bookPath);
  await expect(pub.locator('main')).not.toContainText(comment);
  await p.goto('/staff/comments');
  const record=p.locator('article').filter({hasText:comment});
  await expect(record).toHaveCount(1);
  const moderate = async (status:string) => {
    await record.locator('select[name=status]').selectOption(status);
    await record.locator('[name=reason]').fill(comment);
    await record.getByRole('button',{name:'Save changes'}).click();
  };
  await moderate('approved');
  await pub.reload();
  await expect(pub.locator('main')).toContainText(comment);
  await moderate('rejected');
  await pub.reload();
  await expect(pub.locator('main')).not.toContainText(comment);
});
