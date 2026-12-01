import type { Reporter, Suite, FullConfig } from '@playwright/test/reporter';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

export default class CirculationSeedPlan implements Reporter {
  private directory?: string;

  onBegin(_config: FullConfig, suite: Suite) {
    delete process.env.ALIMS_CIRCULATION_PLAN;
    const groups = new Map<string, Record<string, string>>();
    for (const test of suite.allTests()) {
      const scenario = test.title.split(' ')[0];
      if (basename(test.location.file) !== 'circulation.spec.ts' ||
          !['AL-032', 'AL-033', 'AL-016', 'AL-034', 'AL-035'].includes(scenario) ||
          test.expectedStatus === 'skipped') continue;
      const key = JSON.stringify([test.parent.project()?.name, test.repeatEachIndex]);
      const group = groups.get(key) ?? {};
      group[test.id] = scenario;
      groups.set(key, group);
    }
    if (!groups.size) return;
    this.directory = mkdtempSync(join(tmpdir(), 'alims-circulation-'));
    process.env.ALIMS_CIRCULATION_PLAN = JSON.stringify({
      directory: this.directory, groups: [...groups.values()],
    });
  }

  onEnd() {
    delete process.env.ALIMS_CIRCULATION_PLAN;
    if (this.directory) rmSync(this.directory, { recursive: true, force: true });
  }
}
