import {openStaff,newCatalog,newCopy,newBorrower} from './support/setup';
import type { Page } from '@playwright/test';
import { test, expect, fixture, writes, button, input, row, login } from './support/alims';
import { memberDesk, quickReturn } from './support/circulation';

test('AL-042 Aturan kuota dan tanggal jatuh tempo @write @P0', async ({session}, info) => {
  writes();
  test.setTimeout(600000);
  const f=fixture('AL-042'), staff=await session('Admin'), reviewer=await session('Reviewer'), approver=await session('Approver');
  const path='/staff/loan-policies', code=f.previousPolicy.split(' · ')[0];
  const group=(p:Page)=>p.locator('article').filter({hasText:f.testMemberType}).filter({hasText:code+' · Version '});
  const version=(p:Page,n:number)=>group(p).filter({has:p.getByText(code+' · Version '+n,{exact:true})});
  const active=(p:Page)=>group(p).filter({has:p.getByText('Published',{exact:true})});
  await openStaff(staff,path);
  await expect(active(staff)).toHaveCount(1);
  expect(f.testMemberType).toMatch(/^\[Playwright\]/);
  const previous=Number((await active(staff).innerText()).match(/· Version (\d+)/)![1]);
  const initialRules=await active(staff).innerText();
  const originalQuota=initialRules.match(/Loan limit\s+(\d+)/)![1];
  const originalDays=initialRules.match(/Loan duration\s+(\d+)/)![1];

  // Both revisions inherit the active calendar, including any weekday overrides or closures.
  async function clone() {
    await openStaff(staff,path);
    await expect(version(staff,previous)).toBeVisible();
    const sections=await group(staff).allInnerTexts();
    const next=Math.max(...sections.map(s=>Number(s.match(/· Version (\d+)/)![1])))+1;
    await version(staff,previous).getByRole('button',{name:'Use as template'}).click();
    await expect(version(staff,next)).toContainText('Draft');
    return next;
  }
  async function publish(n:number) {
    await openStaff(staff,path);
    await version(staff,n).getByRole('button',{name:'Set the service calendar'}).click();
    const wizard=staff.getByRole('dialog');
    await wizard.getByRole('button',{name:'Continue'}).click();
    await wizard.getByText('Weekly closed days',{exact:true}).waitFor();
    await wizard.getByRole('button',{name:'Continue'}).click();
    const effective=new Date(Date.now()+2*60000);
    const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(effective).replace(' ','T');
    await info.attach('jadwal-v' + n, { body: local + '+07:00', contentType: 'text/plain' });
    await input(staff,'effective_at').fill(local);
    await wizard.getByRole('button',{name:'Continue'}).click();
    await wizard.getByRole('button',{name:'Submit for review'}).click();
    await expect(version(staff,n)).toContainText('Awaiting review');
    for (const [p,role,action] of [[reviewer,'Reviewer','Confirm review'],[approver,'Approver','Approve scheduled activation']] as const){
      await p.goto(path);
      if(new URL(p.url()).pathname.endsWith('/login')){await login(p,role);await p.goto(path);}
      await version(p,n).getByRole('button',{name:action}).click();
    }
    await expect.poll(async()=>{
      await openStaff(staff,path);
      return version(staff,n).getByText('Published',{exact:true}).count();
    },{timeout:160000,intervals:[3000,7000]}).toBe(1);
    await info.attach('published-v' + n, { body: new Date().toISOString(), contentType: 'text/plain' });
  }
  const memberNumber=await newBorrower(staff,'AL-042');
  const catalog=await newCatalog(staff,'AL-042');
  const barcode=await newCopy(staff,catalog.title), secondBarcode=await newCopy(staff,catalog.title);
  const target=await clone(), restore=await clone();
  await openStaff(staff,f.policyDraftPath);
  const draft=row(staff,code).filter({has:staff.getByRole('cell',{name:String(target),exact:true})});
  await draft.getByRole('button',{name:'Edit'}).click();
  await staff.locator('[id$=".loan_limit"]:visible').fill('1');
  await staff.locator('[id$=".loan_days"]:visible').fill('7');
  await button(staff,f.savePolicyLabel).click();
  await expect(button(staff,f.savePolicyLabel)).toBeHidden();
  let borrowed=false;
  try {
    await test.step('Aktivasi kebijakan uji', () => publish(target));
    await test.step('Verifikasi kalender, checkout, dan batas kuota', async () => {
      const published = version(staff, target);
      await published.getByRole('button', { name: 'View service calendar' }).click();
      const calendar = published.getByRole('dialog');
      const calendarValue = (name: string) =>
        calendar.getByText(name, { exact: true }).locator('xpath=following-sibling::dd[1]');
      const daysText = await calendarValue('Weekly closed days').innerText();
      const datesText = await calendarValue('Additional closed dates').innerText();
      const closedDays = daysText === 'None' ? [] : daysText.split(/,\s*/);
      const closedDates = datesText === 'None' ? [] : datesText.split(/[,\s]+/);
      const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      expect(closedDays.every(day => weekdays.includes(day)) && new Set(closedDays).size < 7,
        'Weekly closed days: ' + daysText).toBe(true);
      expect(closedDates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)),
        'Additional closed dates: ' + datesText).toBe(true);
      await memberDesk(staff,memberNumber);
      await input(staff,'barcodes').fill(barcode);
      await button(staff,'Review checkout').click();
      const book=row(staff,barcode);
      await expect(book).toBeVisible({timeout:10000});
      const due=(await book.getByRole('cell').last().innerText()).split('\n')[0].trim();
      await expect(book).toContainText(barcode);
      const loanDate = (await book.getByRole('cell').first().innerText()).trim();
      const expected = new Date(loanDate + ' 12:00:00 GMT');
      expect(Number.isFinite(expected.getTime()), 'Tanggal pinjam: ' + loanDate).toBe(true);
      expected.setUTCDate(expected.getUTCDate() + 7);
      while (closedDays.includes(weekdays[expected.getUTCDay()]) ||
             closedDates.includes(expected.toISOString().slice(0, 10))) {
        expected.setUTCDate(expected.getUTCDate() + 1);
      }
      expect(due).toBe(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric',
      }).format(expected));
      await button(staff,'Confirm checkout').click();
      const rejection=staff.getByText('Please review the following',{exact:true});
      const receipt=staff.getByRole('heading',{name:/transaction receipt/i});
      await expect(receipt.or(rejection).first()).toBeVisible();
      if(await rejection.isVisible()) throw new Error('Confirm checkout '+barcode+': '+await rejection.locator('..').innerText());
      borrowed=true;
      await memberDesk(staff,memberNumber);
      await expect(row(staff,barcode)).toContainText(due);
      await input(staff,'barcodes').fill(secondBarcode);
      await button(staff,'Review checkout').click();
      await expect(staff.locator('main')).toContainText(f.quotaError);
      await expect(row(staff,secondBarcode).filter({hasText:/On loan/i})).toHaveCount(0);
    });
  } finally {
    await test.step('Pengembalian dan pemulihan kebijakan', async () => {
      try {if(borrowed) await quickReturn(staff,barcode);}
      finally {
        await openStaff(staff,path);
        const targetStatus=await version(staff,target).innerText();
        if (/Published|Approved · scheduled/.test(targetStatus)) await publish(restore);
        const restored=await active(staff).innerText();
        expect(restored).toMatch(new RegExp('Loan limit\\s+'+originalQuota+'\\b'));
        expect(restored).toMatch(new RegExp('Loan duration\\s+'+originalDays+'\\b'));
      }
    });
  }
});
