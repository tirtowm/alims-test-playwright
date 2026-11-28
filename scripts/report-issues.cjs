const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { stripVTControlCharacters } = require('node:util');

async function evidence({ github, context, result, key, run }) {
  const lines = [];
  const errors = result?.errors?.map(error => error.message || error.value).filter(Boolean) || [];
  const message = stripVTControlCharacters(errors.join('\n') || result?.error?.message || '').trim();
  if (message) lines.push('**Pesan error**\n\n' + message.slice(0, 2400).split('\n').map(line => '    ' + line).join('\n'));
  const attachments = result?.attachments || [];
  const screenshot = attachments.find(a => a.name === 'screenshot' && a.contentType === 'image/png' && a.path);
  const trace = attachments.find(a => a.name === 'trace' && a.path);
  const id = createHash('sha256').update(key).digest('hex').slice(0, 20);
  const attempt = process.env.GITHUB_RUN_ATTEMPT;
  const repo = context.repo;
  if (screenshot) {
    const branch = 'qa-screenshots';
    const file = 'screenshots/' + context.runId + '-' + attempt + '/' + id + '.png';
    const response = await github.rest.repos.createOrUpdateFileContents({
      ...repo, branch, path: file, message: 'QA screenshot ' + context.runId + '/' + attempt,
      content: fs.readFileSync(screenshot.path).toString('base64'),
    });
    const url = process.env.GITHUB_SERVER_URL + '/' + process.env.GITHUB_REPOSITORY;
    lines.push('![Screenshot saat gagal](' + url + '/blob/' + response.data.commit.sha + '/' + file + '?raw=true)');
  }
  if (trace) {
    const { DefaultArtifactClient } = await import('@actions/artifact');
    const { id: artifact } = await new DefaultArtifactClient().uploadArtifact(
      'trace-' + id + '-' + attempt, [trace.path], path.dirname(trace.path), { retentionDays: 7 });
    lines.push('[Unduh trace Playwright (7 hari)](' + run.split('/attempts/')[0] + '/artifacts/' + artifact + ')');
  }
  return lines;
}

module.exports = async function reportIssues({ github, context, closePassed = false, retest = false, reportFile = process.env.ALIMS_JSON_REPORT }) {
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  const outcomes = [];
  function visit(suite, parents) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests) {
        const passed = closePassed && test.status === 'expected' && test.expectedStatus === 'passed' &&
          test.results.at(-1)?.status === 'passed';
        if (!passed && test.status !== 'unexpected') continue;
        const title = [...parents, spec.title].filter(Boolean).join(' › ');
        const key = JSON.stringify([spec.file, title, test.projectName]);
        const marker = '<!-- alims-qa:' + createHash('sha256').update(key).digest('hex') + ' -->';
        outcomes.push({ spec, test, title, marker, passed });
      }
    }
    for (const child of suite.suites || []) visit(child, [...parents, child.title]);
  }
  for (const suite of report.suites) visit(suite, []);
  if (!outcomes.length) return;

  const target = context.repo;
  const open = await github.paginate(github.rest.issues.listForRepo, { ...target, state: 'open', per_page: 100 });
  const run = process.env.GITHUB_SERVER_URL + '/' + process.env.GITHUB_REPOSITORY +
    '/actions/runs/' + context.runId + '/attempts/' + process.env.GITHUB_RUN_ATTEMPT;
  for (const { spec, test, title, marker, passed } of outcomes) {
    const existing = open.find(issue => !issue.pull_request && issue.body?.includes(marker));
    if (passed) {
      if (existing) {
        const issue = { ...target, issue_number: existing.number };
        const body = ['Skenario **' + title + '** lulus saat diuji ulang.',
          '**Commit** `' + context.sha + '`', '[Buka run GitHub Actions](' + run + ')'].join('\n\n');
        await github.rest.issues.createComment({ ...issue, body });
        await github.rest.issues.update({ ...issue, state: 'closed', state_reason: 'completed' });
      }
      continue;
    }
    const actual = test.results.at(-1)?.status || 'unknown';
    const body = [marker, ...(retest ? ['**Hasil uji ulang**'] : []), '**Skenario** ' + title, '**Lokasi** `' + spec.file + ':' + spec.line + '`',
      '**Status Playwright** aktual `' + actual + '`, ekspektasi `' + test.expectedStatus + '`',
      '**Commit** `' + context.sha + '`', ...await evidence({ github, context, result: test.results.at(-1), key: retest ? marker + '-retest' : marker, run }),
      '[Buka run GitHub Actions](' + run + ')'].join('\n\n');
    if (existing) {
      await github.rest.issues.createComment({ ...target, issue_number: existing.number, body });
    } else {
      const response = await github.rest.issues.create({ ...target, title: ('[QA ALiMS] ' + title).slice(0, 240), body });
      open.push(response.data);
    }
  }
};
