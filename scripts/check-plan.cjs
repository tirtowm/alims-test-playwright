const { execFileSync } = require('node:child_process');
const cases = require('../e2e-tests/data/cases.json');
const controls = require('../e2e-tests/data/controls.json');
const listing = execFileSync(process.execPath, [
  require.resolve('@playwright/test/cli'), 'test', '--list', '--reporter=list'
], {encoding:'utf8'});
const registered = new Set(listing.match(/\b(?:AL|UI)-\d{3}\b/g));
const missing = [...cases,...controls].filter(item => !registered.has(item.ID));
if (missing.length) {
  console.error('ID Excel belum ditemukan:', missing.map(item=>item.ID).join(', '));
  process.exitCode=1;
} else {
  console.log(cases.length+' ID bisnis dan '+controls.length+' ID kontrol terdaftar.');
  console.log(listing.trim().split('\n').at(-1));
  console.log('Pemeriksaan registrasi selesai tanpa membuka browser.');
}
