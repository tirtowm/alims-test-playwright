import {openPortal,newCatalog,newCopy,newBorrower} from './support/setup';
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { seedLoans, newIncident } from './support/incidents';
import {
  test,
  expect,
  fixture,
  writes,
  visit,
  login,
  button,
  input,
  row,
  action,
  fresh,
} from './support/alims';
import { checkout, quickReturn, memberDesk } from './support/circulation';
// Keep selected cases in one worker, while allowing later tests to run after a failure.
test.describe.configure({ mode: 'default' });

async function readLedger(page: Page) {
  if (new URL(page.url()).pathname === '/member') await page.reload();
  await openPortal(page, '/member#charges', 'Member');
  const ledger = page.locator('#charges');
  await expect(ledger).toBeVisible();
  return ledger;
}

type SeedResult = { codes: string[]; overdueId?: string };
type SeedPlan = { directory: string; groups: Record<string, string>[] };

async function circulationSeed(session: (role: 'Admin' | 'Member') => Promise<Page>, scenario: string): Promise<SeedResult> {
  const info = test.info();
  const plan: SeedPlan | undefined = process.env.ALIMS_CIRCULATION_PLAN
    ? JSON.parse(process.env.ALIMS_CIRCULATION_PLAN) : undefined;
  const group = plan?.groups.find(group => group[info.testId] === scenario);
  const manifest = group && plan ? join(plan.directory, Object.keys(group)[0] + '.json') : undefined;
  // A replacement worker can use untouched rows. A retry needs fresh data.
  if (manifest && !info.retry && existsSync(manifest)) {
    return JSON.parse(readFileSync(manifest, 'utf8'))[scenario];
  }
  const selected = group && !info.retry ? Object.values(group) : [scenario];
  const requests = selected.map(id => {
    const f = fixture(id === 'AL-034' ? 'AL-016' : id);
    return { scenario: id, member: f.memberNumber, count: id === 'AL-034' ? 4 : 1,
      overdueFine: id === 'AL-035' ? Number(f.amount) : undefined };
  });
  const staff = await session('Admin');
  const member = selected.includes('AL-035') ? await session('Member') : undefined;
  async function overdueIds(page: Page) {
    const ledger = await readLedger(page);
    const labels = ledger.locator('.member-charge-row > span:first-child').filter({ hasText: /^Overdue\s*#/ });
    return (await labels.locator('small').allTextContents()).map(label => label.trim().slice(1));
  }
  const prior = new Set(member ? await overdueIds(member) : []);
  const rows = await seedLoans(staff, requests);
  const result: Record<string, SeedResult> = {};
  for (const row of rows) (result[row.scenario] ??= { codes: [] }).codes.push(row.code);
  if (member) {
    const added = (await overdueIds(member)).filter(id => !prior.has(id));
    expect(added, 'Satu tagihan overdue baru untuk anggota uji').toHaveLength(1);
    result['AL-035'].overdueId = added[0];
  }
  if (manifest && !info.retry) {
    writeFileSync(manifest + '.tmp', JSON.stringify(result));
    renameSync(manifest + '.tmp', manifest);
  }
  return result[scenario];
}

for (const id of ['AL-012', 'AL-020', 'AL-023']) {
  test(
    id + ' Sirkulasi eksemplar @write ' + (id === 'AL-012' ? '@P0' : '@P1'),
    async ({ session }) => {
      writes();
      const f = fixture(id),
        staff = await session('Admin');
      // Account provisioning and two separate copy wizards are part of these scenarios.
      test.setTimeout(180000);
      const catalog=await newCatalog(staff,id);
      const barcode=await newCopy(staff,catalog.title);
      const secondBarcode=id==='AL-020'?await newCopy(staff,catalog.title):'';
      const portal=id==='AL-012'?await session('QaA'):undefined;
      const memberNumber=await newBorrower(staff,id,portal);
      await checkout(staff, memberNumber, barcode);
      try {
        if (id === 'AL-012') {
          const loan = row(staff, barcode)
            .filter({ hasText: /On loan/i })
            .first();
          const due=(await loan.getByRole('cell').filter({hasText:'Renewals:'}).innerText()).match(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/)?.[0];
          if(!due) throw Error('Tanggal jatuh tempo awal tidak tampil');
          const expected=new Date(due+' 12:00:00 GMT+0700');
          expected.setUTCDate(expected.getUTCDate()+7);
          const renewedDue=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta'}).format(expected);
          await loan.getByRole('link', { name: 'Renew' }).click();
          await button(staff, 'Confirm renewal').click();
          const member = portal!;
          await member.goto('/member/history');
          await expect(member.locator('main')).toContainText(barcode);
          await expect(member.locator('main')).toContainText('Due date: '+renewedDue);
        } else if (id === 'AL-020') {
          const pub = await session('Publik');
          await pub.goto(catalog.bookPath);
          for (const [code, state] of [
            [barcode, /On loan/i],
            [secondBarcode, /Available|On shelf/i],
          ]) {
            await expect(
              pub
                .locator('.availability-row')
                .filter({ hasText: code as string }),
            ).toContainText(state as RegExp);
          }
        } else {
          await staff.goto('/admin');
          await staff
            .getByRole('link', { name: /Active loans.*View list/is })
            .first()
            .click();
          await expect(staff).toHaveURL(/status=active/);
          await expect(row(staff, barcode).first()).toBeVisible();
          await staff.goto('/staff/reports/services?type=loans&member='+encodeURIComponent(memberNumber));
          await expect(staff.locator('main')).toContainText(barcode);
        }
      } finally {
        await quickReturn(staff, barcode);
      }
      await staff.goto('/staff/circulation?'+new URLSearchParams({member_number:memberNumber,section:'history',status:'returned',barcode}));
      await expect(
        row(staff, barcode)
          .filter({ hasText: /Returned/i })
          .first(),
      ).toBeVisible();
    },
  );
}
for (const [id, kind] of [
  ['AL-032', 'damaged'],
  ['AL-033', 'lost'],
]) {
  test(
    id + ' Pencatatan ' + kind + ' @write ' + '@P0',
    async ({ session }) => {
      writes();
      const f = fixture(id),
        staff = await session('Admin');
      test.setTimeout(900000);
      const { codes: [barcode] } = await circulationSeed(session, id);
      await staff.goto('/staff/circulation?'+new URLSearchParams({member_number:f.memberNumber,barcode}));
      const loan = row(staff,barcode).filter({has:button(staff,'Special handling')});
      await expect(loan).toHaveCount(1);
      await loan.getByRole('button',{name:'Special handling'}).click();
      const form=loan.locator('form').filter({has:button(staff,'Save handling record')});
      await form.locator('[name=kind]').selectOption(kind);
      await form.locator('[name=amount]').fill(f.amount);
      await form.locator('[name=reason]').fill('[Playwright] '+barcode);
      await form.locator('[name=recommendation]').fill('[Playwright] Pemeriksaan '+barcode);
      await form.getByRole('checkbox').check();
      await form.getByRole('button',{name:'Save handling record'}).click();
      await visit(staff,'/staff/incidents?q='+barcode);
      const incident=row(staff,barcode);
      await expect(incident).toHaveCount(1);
      await incident.getByRole('link',{name:'Review case'}).click();
      await expect(staff.locator('main')).toContainText(kind==='lost'?'Lost':'Damaged');
      await expect(staff.locator('main')).toContainText('No charge has been recorded for this incident.');
      await expect(staff.locator('main')).toContainText(f.memberNumber);
      const member=await session('Member');
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta'}).format(new Date());
      await openPortal(member,'/member/history?from='+today+'&to='+today+'&status=all','Member');
      await expect(member.getByText(barcode,{exact:true})).toBeVisible();
    },
  );
}
async function decide(p: import('@playwright/test').Page, decision:'approve'|'reject') {
  await expect(p.getByText('Awaiting approval',{exact:true})).toBeVisible();
  const form=p.locator('form[action*="/staff/incident-assessments/"]').filter({has:button(p,'Approve')});
  await form.locator('[name=reason]').fill(fresh(decision));
  await form.locator('button[value="'+decision+'"]').click();
  await expect(p.getByText(decision==='approve'?'Approved':'Rejected',{exact:true}).first()).toBeVisible();
}
for (const scenario of ['AL-016','AL-034']) {
  test(scenario + (scenario==='AL-016' ? ' Tagihan kehilangan @write @P1' : ' Keputusan approval rusak/hilang @write @P0'), async ({session}, info)=>{
    writes();
    test.setTimeout(900000);
    const staff=await session('Admin');
    const f=fixture('AL-016');
    const cases: ['lost'|'damaged','approve'|'reject'][] = scenario==='AL-016'
      ? [['lost','approve']]
      : [['damaged','approve'],['damaged','reject'],['lost','approve'],['lost','reject']];
    const { codes } = await circulationSeed(session, scenario);
    const reviewer=await session('Approver');
    for (const [i,[kind,decision]] of cases.entries()) {
      const incident=await newIncident(staff,f.memberNumber,codes[i],kind,f.amount);
      await reviewer.goto(incident);
      await expect(reviewer.locator('main')).toContainText('[Playwright] '+codes[i]);
      await decide(reviewer,decision);
      await reviewer.reload();
      const detail=await reviewer.locator('main').innerText();
      const charge=detail.match(/Charge & payments\s+#(\d+)\b/)?.[1];
      if(decision==='approve') expect(charge).toBeTruthy();
      else {
        expect(charge).toBeUndefined();
        expect(detail).toContain('No charge has been recorded for this incident.');
      }
      const result={scenario,barcode:codes[i],incident,kind,decision,charge:charge??null};
      console.log(JSON.stringify(result));
      await info.attach(codes[i]+'.json',{body:JSON.stringify(result),contentType:'application/json'});
      if(scenario==='AL-016'){
        const member=await session('Member');
        await member.goto('/member#charges');
        if(new URL(member.url()).pathname.endsWith('/login')){await login(member,'Member');await member.goto('/member#charges');}
        await expectMemberBalance(member, 'Lost', charge!, f.expectedCharge);
        const report = await chargeTransactions(staff,f.memberNumber,charge!);
        expect(report.filter(r=>r['Transaction']==='Charge').map(r=>r['Amount (IDR)'])).toEqual([f.expectedCharge]);
      }
    }
  });
}
async function expectMemberBalance(member: import('@playwright/test').Page, kind: string, id: string, amount: string) {
  const entry = member.locator('#charges .member-charge-row').filter({has: member.getByText('#' + id, {exact: true})});
  await expect(entry.locator('span').first()).toHaveText(kind + ' #' + id);
  await expect(entry.getByText('Outstanding', {exact: true})).toBeVisible();
  await expect(entry.locator('strong')).toHaveText(amount);
}
async function chargeTransactions(staff:import('@playwright/test').Page, member:string, id:string) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta'}).format(new Date());
  await visit(staff,'/staff/reports/services?'+new URLSearchParams({type:'fines',member,from:today,to:today}));
  const results:Record<string,string>[]=[];
  do {
    const table=staff.locator('table').filter({has:staff.getByRole('columnheader',{name:'Charge ID',exact:true})});
    const headers=(await table.locator('thead th').allTextContents()).map(s=>s.trim());
    expect(headers).toContain('Charge ID');
    const entries=await table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.querySelectorAll('td'),c=>c.innerText.trim())));
    for(const cells of entries){
      const record=Object.fromEntries(headers.map((h,i)=>[h,cells[i]]));
      if(record['Charge ID']===id && record['Member number']===member) results.push(record);
    }
    const next=staff.getByRole('link',{name:/^Next/});
    if(!await next.count()) break;
    await next.click();
  } while(true);
  return results;
}
test('AL-035 Pembayaran denda @write @P0', async ({ session }, info) => {
  writes();
  test.setTimeout(900000);
  const f = fixture('AL-035');
  const staff = await session('Admin');
  const member = await session('Member');
  const { codes: [barcode], overdueId } = await circulationSeed(session, 'AL-035');
  if (!overdueId) throw Error('ID tagihan overdue belum tersedia');
  const id = overdueId;
  const reference = '[Playwright] Pembayaran '+barcode;
  const deskPath = '/staff/circulation?section=charges&member_number='+f.memberNumber;
  const charge = staff.locator('tr').filter({has:staff.locator('th[scope=row] small').filter({hasText:new RegExp('^#'+id+'$')})});
  async function checkBalance(paid:boolean) {
    const balance = paid ? f.zeroBalance : f.displayAmount;
    await readLedger(member);
    await expectMemberBalance(member, 'Overdue', id, balance);
    const rows=await chargeTransactions(staff,f.memberNumber,id);
    expect(rows).toHaveLength(paid?2:1);
    const amounts=rows.map(r=>[r['Transaction'],r['Amount (IDR)']]);
    expect(amounts).toContainEqual(['Charge',f.displayAmount]);
    if(paid){
      expect(amounts).toContainEqual(['Payment','-'+f.displayAmount]);
      expect(rows.find(r=>r.Transaction==='Payment')!.Description).toBe(reference);
    }
    expect(amounts.reduce((sum,[,amount])=>sum+Number(amount.replace(/,/g,'')),0)).toBe(Number(balance.replace(/,/g,'')));
  }
  await checkBalance(false);
  await staff.goto(deskPath);
  await charge.getByRole('button',{name:/Transactions & adjustments/}).click();
  await charge.locator('summary').filter({hasText:'Record settlement'}).click();
  const form=charge.locator('form').filter({has:button(staff,'Record settlement')});
  await form.locator('[name=kind]').selectOption('payment');
  await form.locator('[name=amount]').fill(f.amount);
  await form.locator('[name=reason]').fill(reference);
  await form.getByRole('button',{name:'Record settlement'}).click();
  const dialog=staff.getByRole('dialog');
  if(await dialog.isVisible()) await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
  await checkBalance(true);
  await staff.goto(deskPath);
  await charge.getByRole('button',{name:/Transactions & adjustments/}).click();
  const payment=charge.locator('tr').filter({has:staff.getByText(reference,{exact:true})});
  await expect(payment).toHaveCount(1);
  const paymentId=(await payment.locator('th, td').first().innerText()).match(/Payment\s+#(\d+)/)?.[1];
  expect(paymentId).toBeTruthy();
  const result={barcode,chargeId:id,paymentId,before:f.displayAmount,after:f.zeroBalance,reference};
  console.log('AL-035',JSON.stringify(result));
  await info.attach('pembayaran.json',{body:JSON.stringify(result),contentType:'application/json'});
});
