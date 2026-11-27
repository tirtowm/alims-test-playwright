const fs = require('node:fs');
const path = require('node:path');
const reportIssues = require('./report-issues.cjs');

module.exports = async function runGroups({ github, context, core, exec }) {
  const cli = require.resolve('@playwright/test/cli');
  const temp = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'alims-groups-'));
  const json = path.join(temp, 'results.json');
  const blobs = path.join(temp, 'blobs');
  fs.mkdirSync(blobs);
  const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: json };
  await exec.exec(process.execPath, [cli, 'test', '--list', '--reporter=json'], { env });
  const plan = JSON.parse(fs.readFileSync(json, 'utf8'));
  const files = [...new Set(plan.suites.map(suite => suite.file))].sort();
  if (!files.length) throw new Error('Tidak ada spec dalam daftar Playwright.');

  const summary = [['Spec', 'Lulus', 'Flaky', 'Gagal', 'Dilewati']];
  let failed = false;
  for (const [index, file] of files.entries()) {
    core.startGroup(file);
    try {
      fs.rmSync(json, { force: true });
      const blob = path.join(temp, 'current', 'report.zip');
      const parts = file.split(/[\\/]/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const filter = '(?:^|[\\\\/])' + parts.join('[\\\\/]') + '$';
      const code = await exec.exec(process.execPath, [cli, 'test', filter, '--reporter=list,json,blob'], {
        env: { ...env, PLAYWRIGHT_BLOB_OUTPUT_FILE: blob },
        ignoreReturnCode: true,
      });
      if (code !== 0) failed = true;
      if (!fs.existsSync(blob)) throw new Error('Laporan blob tidak terbentuk.');
      fs.renameSync(blob, path.join(blobs, 'group-' + index + '.zip'));
      const { stats } = JSON.parse(fs.readFileSync(json, 'utf8'));
      summary.push([file, stats.expected, stats.flaky, stats.unexpected, stats.skipped].map(String));
      if (stats.unexpected) await reportIssues({ github, context, reportFile: json });
    } catch (error) {
      core.error(file + ': ' + error.message);
      failed = true;
    } finally {
      core.endGroup();
    }
  }
  fs.rmSync(json, { force: true });
  if (fs.readdirSync(blobs).length) core.setOutput('blobs', blobs);
  await core.summary.addTable(summary).write();
  if (failed) core.setFailed('Ada spec atau langkah pelaporan yang gagal. Lihat log per spec.');
};
