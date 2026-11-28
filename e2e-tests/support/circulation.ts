import type { Page } from '@playwright/test';
import { input, button, expect, row, login } from './alims';
export async function memberDesk(p: Page, number: string) {
  await p.goto('/staff/circulation');
  if(new URL(p.url()).pathname.endsWith('/login')){await login(p,'Admin');await p.goto('/staff/circulation');}
  await input(p, 'member_number').fill(number);
  await button(p, 'Find member').click();
  const barcodes = input(p, 'barcodes');
  await expect.poll(async () => {
    const path = new URL(p.url()).pathname;
    return path.endsWith('/login') || await barcodes.isVisible();
  }, { message: 'Find member: menunggu formulir barcode atau pengalihan ke login' }).toBe(true);
  const path = new URL(p.url()).pathname;
  if (path.endsWith('/login')) {
    throw new Error('Find member untuk ' + number + ' dialihkan ke ' + path + ' sebelum formulir barcode tampil.');
  }
}
export async function checkout(p: Page, number: string, barcode: string) {
  await memberDesk(p, number);
  await input(p, 'barcodes').fill(barcode);
  await button(p, 'Review checkout').click();
  const confirm = button(p, /Confirm checkout|Confirm check out/i);
  const rejected = p.getByText('Please review the following', {exact:true});
  await expect(confirm.or(rejected).first()).toBeVisible();
  if (await rejected.isVisible()) {
    const alert = await rejected.locator('..').innerText();
    throw new Error('Checkout ditolak untuk '+number+' / '+barcode+' — '+alert);
  }
  await confirm.click();
  await memberDesk(p, number);
  await expect(
    row(p, barcode)
      .filter({ hasText: /On loan/i })
      .first(),
  ).toBeVisible();
}
export async function quickReturn(p: Page, barcode: string) {
  await p.goto('/staff/quick-return');
  if(new URL(p.url()).pathname.endsWith('/login')){await login(p,'Admin');await p.goto('/staff/quick-return');}
  await input(p, 'barcode').fill(barcode);
  await button(p, 'Return').click();
  const body=p.locator('main');
  try{await expect(body).toContainText(barcode);}catch(error){
    if(!new URL(p.url()).pathname.endsWith('/login') && !await p.getByText(/This submission was not processed/i).isVisible())throw error;
    await login(p,'Admin');
    await p.goto('/staff/circulation?'+new URLSearchParams({section:'history',status:'all',barcode}));
    const loan=row(p,barcode).filter({visible:true});
    await expect(loan).toHaveCount(1);
    if(await loan.getByText('Returned',{exact:true}).isVisible())return;
    await expect(loan.getByText('On loan',{exact:true})).toBeVisible();
    await p.goto('/staff/quick-return');
    await input(p,'barcode').fill(barcode);await button(p,'Return').click();
    await expect(body).toContainText(barcode);
  }

}
