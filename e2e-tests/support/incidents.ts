import { openStaff } from './setup';
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { button, expect, login, row } from './alims';

export type LoanRequest = { scenario: string; member: string; count: number; overdueFine?: number };

export async function seedLoans(page: Page, requests: LoanRequest[]) {
  const run = randomUUID().slice(0, 13);
  const rows = requests.flatMap(request =>
    Array.from({ length: request.count }, (_, i) => ({
      ...request, code: 'PW-' + request.scenario + '-' + run + '-' + (i + 1),
    }))
  );
  const date = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta'});
  const today = new Date();
  const due = new Date(today.getTime() + 7 * 86400000);
  const previousDay = date.format(new Date(today.getTime()-86400000));
  const loanDay = date.format(new Date(today.getTime()-2*86400000));
  for (const kind of ['bibliography','loans'] as const) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile('test-assets/seed-' + kind + '.xlsx');
    const sheet = workbook.getWorksheet('Data')!;
    for (const [i, { code, member, overdueFine }] of rows.entries()) {
      const title = '[Playwright] ' + code;
      sheet.getRow(i+2).values = kind === 'bibliography'
        ? ['CAT-'+code,title,null,null,null,null,null,null,today.getFullYear().toString(),'BOOK','id',null,null,null,null,null,title,code,'MAIN']
        : overdueFine === undefined
          ? ['LOAN-'+code,member,code,date.format(today),date.format(due),null,0,0,0,0,null,title]
          : ['LOAN-'+code,member,code,loanDay,previousDay,date.format(today),1,overdueFine,0,0,null,title];
    }
    const upload = {name:'[Playwright] '+kind+' '+run+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await workbook.xlsx.writeBuffer())};
    for (let attempt = 1; attempt <= 3; attempt++) {
      await openStaff(page, '/staff/excel-import');
      const form=page.locator('form').filter({has:page.locator('input[name=kind][value="'+kind+'"]')});
      await form.locator('input[type=file]').setInputFiles(upload);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/staff/excel-import/preview'),
        form.evaluate((el: HTMLFormElement)=>el.requestSubmit()),
      ]);
      if (response.status() === 429 && attempt < 3) {
        const seconds = Number(response.headers()['retry-after']);
        await new Promise(resolve => setTimeout(resolve, 1000 * (Number.isFinite(seconds) && seconds > 0 ? seconds + 1 : 60)));
        continue;
      }
      expect(response.status(), 'Respons unggah '+kind).toBeLessThan(400);
      await page.waitForURL(/\/staff\/excel-import\/\d+/, {timeout: 30000});
      break;
    }
    console.log(kind, new URL(page.url()).pathname, rows.map(row => row.code).join(', '));
    const save=button(page,'Save to ALiMS');
    const job = new URL(page.url()).pathname;
    for (const stage of ['preview','commit']) {
      await expect.poll(async ()=>{
        try {
          await page.goto(job,{waitUntil:'domcontentloaded'});
        } catch(error) {
          // The progress page refreshes itself while the import worker is active.
          if (!(error instanceof Error) || !/interrupted by another navigation|net::ERR_ABORTED/.test(error.message) || new URL(page.url()).pathname!==job) throw error;
          return false;
        }
        if (new URL(page.url()).pathname.endsWith('/login')) {
          await login(page,'Admin');
          await page.goto(job);
        }
        const body=await page.locator('main').innerText();
        if (/^Failed$|^Needs correction\s*\n\s*[1-9]\d*\s*$/im.test(body)) throw new Error(body.slice(0,1800));
        return stage==='preview' ? save.isVisible() : body.includes('Created: '+rows.length+' · Previously imported: 0');
      },{timeout:180000,intervals:[5000,10000,15000]}).toBeTruthy();
      if(stage==='preview'){
        const [response]=await Promise.all([
          page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname===job+'/apply'),
          save.click(),
        ]);
        expect(response.status(),'Respons konfirmasi impor '+job).toBeLessThan(400);
      }
    }
  }
  return rows;
}

export async function newIncident(page:Page, member:string, code:string, kind:'lost'|'damaged', amount:string) {
  const note='[Playwright] '+code;
  await openStaff(page,'/staff/circulation?'+new URLSearchParams({member_number:member,barcode:code}));
  const loan=row(page,code).filter({has:button(page,'Special handling')});
  await expect(loan).toHaveCount(1);
  await loan.getByRole('button',{name:'Special handling'}).click({timeout:10000});
  const form=loan.locator('form').filter({has:button(page,'Save handling record')});
  await form.locator('[name=kind]').selectOption(kind);
  await form.locator('[name=amount]').fill(amount);
  await form.locator('[name=reason]').fill(note);
  await form.locator('[name=recommendation]').fill(note);
  await form.getByRole('checkbox').check();
  await form.getByRole('button',{name:'Save handling record'}).click();
  await openStaff(page,'/staff/incidents?q='+code);
  await row(page,code).getByRole('link',{name:'Review case'}).click();
  await expect(page.locator('main')).toContainText(note);
  if (kind==='damaged') {
    const evidence=await page.context().newPage();
    try {
      await evidence.setContent('<h2>[Playwright] Simulasi kerusakan</h2><p>'+code+'</p>');
      await page.locator('input[type=file]').setInputFiles({name:note+'.png',mimeType:'image/png',buffer:await evidence.screenshot()});
      await expect(page.getByText('Evidence added',{exact:true})).toBeVisible();
    } finally { await evidence.close(); }
  }
  const submit=button(page,'Submit for approval');
  await page.locator('form').filter({has:submit}).locator('[name=reason]').fill(note);
  await submit.click();
  await expect(page.getByText('Awaiting approval',{exact:true})).toBeVisible();
  return new URL(page.url()).pathname;
}
