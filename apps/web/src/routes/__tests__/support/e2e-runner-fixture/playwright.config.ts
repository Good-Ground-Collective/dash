import { defineConfig } from '@playwright/test';
import { z } from 'zod';
import { E2eGroupConfig } from '#support/projects/e2e-group-config.ts';
import { E2eGroups } from '#support/projects/e2e-groups.ts';

const scenario = z
  .enum(['all-pass', 'first-group-fails', 'second-group-skipped'])
  .parse(process.env['DASH_E2E_FIXTURE_SCENARIO']);

/** Narrowing needs a server for each project. It is left out of the exported config, so none starts. */
const unstartedUrl = 'http://unstarted.invalid';

const names = Array.from(
  { length: E2eGroups.LARGEST_GROUP + 1 },
  (_, index) => `project-${index}`,
);
const [first = [], second = []] = E2eGroups.of(names);
const failing = scenario === 'first-group-fails' ? first.slice(0, 1) : [];
const skipped = scenario === 'second-group-skipped' ? second : [];

const suite = defineConfig({
  testDir: '.',
  testMatch: 'outcome.test.ts',
  reporter: 'list',
  projects: names.map((name) => ({
    name,
    metadata: { fails: failing.includes(name), skips: skipped.includes(name) },
    use: { baseURL: unstartedUrl },
  })),
  webServer: [{ command: 'exit 1', url: unstartedUrl }],
});

const group = process.env['DASH_E2E_GROUP'];

// eslint-disable-next-line import-x/no-default-export -- Playwright reads its config from the default export
export default {
  ...(group === undefined
    ? suite
    : E2eGroupConfig.narrow(
        suite,
        group.split(','),
        process.env['DASH_E2E_GROUP_REPORT'],
      )),
  webServer: [],
};
