const fs = require('node:fs');
const { createHash } = require('node:crypto');

module.exports = async function reportIssues({ github, context, reportFile = process.env.ALIMS_JSON_REPORT }) {
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  const failures = [];
  function visit(suite, parents) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests) {
        if (test.status !== 'unexpected') continue;
        const title = [...parents, spec.title].filter(Boolean).join(' › ');
        const key = JSON.stringify([spec.file, title, test.projectName]);
        const marker = '<!-- alims-qa:' + createHash('sha256').update(key).digest('hex') + ' -->';
        failures.push({ spec, test, title, marker });
      }
    }
    for (const child of suite.suites || []) visit(child, [...parents, child.title]);
  }
  for (const suite of report.suites) visit(suite, []);
  if (!failures.length) return;

  const target = context.repo;
  const open = await github.paginate(github.rest.issues.listForRepo, { ...target, state: 'open', per_page: 100 });
  const run = process.env.GITHUB_SERVER_URL + '/' + process.env.GITHUB_REPOSITORY +
    '/actions/runs/' + context.runId + '/attempts/' + process.env.GITHUB_RUN_ATTEMPT;
  for (const { spec, test, title, marker } of failures) {
    const actual = test.results.at(-1)?.status || 'unknown';
    const body = [marker, '**Skenario** ' + title, '**Lokasi** `' + spec.file + ':' + spec.line + '`',
      '**Status Playwright** aktual `' + actual + '`, ekspektasi `' + test.expectedStatus + '`',
      '**Commit** `' + context.sha + '`', '[Bukti dan detail assertion di GitHub Actions](' + run + ')'].join('\n\n');
    const existing = open.find(issue => !issue.pull_request && issue.body?.includes(marker));
    if (existing) {
      await github.rest.issues.createComment({ ...target, issue_number: existing.number, body });
    } else {
      const response = await github.rest.issues.create({ ...target, title: ('[QA ALiMS] ' + title).slice(0, 240), body });
      open.push(response.data);
    }
  }
};
