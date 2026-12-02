const fs = require('node:fs');
const path = require('node:path');
const reportIssues = require('./report-issues.cjs');

async function listSpecs(exec) {
  const cli = require.resolve('@playwright/test/cli');
  const { stdout } = await exec.getExecOutput(process.execPath, [cli, 'test', '--list', '--reporter=json'], { silent: true });
  const plan = JSON.parse(stdout);
  const files = [...new Set(plan.suites.map(suite => suite.file))].sort();
  if (!files.length) throw new Error('Tidak ada spec dalam daftar Playwright.');
  return files;
}

module.exports = async function runGroups({ github, context, core, exec, spec, groupIndex = 0, retestFailures = false }) {
  const cli = require.resolve('@playwright/test/cli');
  const temp = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'alims-groups-'));
  const json = path.join(temp, 'results.json');
  const blobs = path.join(temp, 'blobs');
  fs.mkdirSync(blobs);
  const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: json };
  const files = spec ? [spec] : await listSpecs(exec);

  const summary = [['Spec', 'Lulus', 'Flaky', 'Gagal', 'Dilewati']];
  const queue = new Set();
  function collectFailures(suite, titlePath) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests) {
        if (test.status !== 'unexpected') continue;
        const parts = [spec.file, ...titlePath, spec.title];
        if (test.projectName) parts.unshift('[' + test.projectName + ']');
        queue.add(parts.join(' › '));
      }
    }
    for (const child of suite.suites || []) collectFailures(child, [...titlePath, child.title]);
  }
  let failed = false;
  for (const [index, file] of files.entries()) {
    core.startGroup(file);
    try {
      fs.rmSync(json, { force: true });
      const blob = path.join(temp, 'current', 'report.zip');
      const parts = file.split(/[\\/]/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const filter = '(?:^|[\\\\/])' + parts.join('[\\\\/]') + '$';
      const code = await exec.exec(process.execPath, [cli, 'test', filter, '--reporter=list,json,blob,./e2e-tests/support/circulation-seed-plan.ts'], {
        env: { ...env, PLAYWRIGHT_BLOB_OUTPUT_FILE: blob },
        ignoreReturnCode: true,
      });
      const { stats, suites, errors } = JSON.parse(fs.readFileSync(json, 'utf8'));
      const queuedBefore = queue.size;
      if (retestFailures) for (const suite of suites) collectFailures(suite, []);
      const allFailuresQueued = stats.unexpected > 0 && queue.size - queuedBefore === stats.unexpected;
      if (errors?.length || ((code !== 0 || stats.unexpected > 0) && !allFailuresQueued)) failed = true;
      if (!fs.existsSync(blob)) throw new Error('Laporan blob tidak terbentuk.');
      fs.renameSync(blob, path.join(blobs, 'group-' + (groupIndex + index) + '.zip'));
      summary.push([file, stats.expected, stats.flaky, stats.unexpected, stats.skipped].map(String));
      if (stats.unexpected) await reportIssues({ github, context, reportFile: json });
    } catch (error) {
      core.error(file + ': ' + error.message);
      failed = true;
    } finally {
      core.endGroup();
    }
  }
  const retests = [['Skenario', 'Hasil uji ulang']];
  const selection = path.join(temp, 'retest.txt');
  for (const scenario of queue) {
    core.startGroup('Uji ulang: ' + scenario);
    try {
      fs.writeFileSync(selection, scenario + '\n');
      fs.rmSync(json, { force: true });
      const code = await exec.exec(process.execPath, [
        cli, 'test', '--test-list', selection, '--retries=0', '--workers=1', '--reporter=list,json,./e2e-tests/support/circulation-seed-plan.ts',
      ], { env, ignoreReturnCode: true });
      const { stats, errors } = JSON.parse(fs.readFileSync(json, 'utf8'));
      if (stats.expected + stats.unexpected + stats.skipped + stats.flaky !== 1)
        throw new Error('Uji ulang harus memilih tepat satu tes.');
      const passed = code === 0 && stats.expected === 1 && !errors?.length;
      if (!passed) failed = true;
      await reportIssues({ github, context, reportFile: json, closePassed: passed, retest: true });
      retests.push([scenario, passed ? 'Lulus' : stats.unexpected ? 'Gagal' : 'Belum terverifikasi']);
    } catch (error) {
      core.error(scenario + ': ' + error.message);
      retests.push([scenario, 'Kesalahan eksekusi atau pelaporan']);
      failed = true;
    } finally {
      core.endGroup();
    }
  }
  fs.rmSync(json, { force: true });
  if (fs.readdirSync(blobs).length) core.setOutput('blobs', blobs);
  core.summary.addTable(summary);
  if (queue.size) core.summary.addTable(retests);
  await core.summary.write();
  if (failed) core.setFailed('Ada spec atau langkah pelaporan yang gagal. Lihat log per spec.');
};

module.exports.listSpecs = listSpecs;
