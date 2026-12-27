import { execFile } from 'node:child_process';
import { cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { e2eEnvironment } from '#support/config/e2e-environment.ts';

/**
 * Where the fixture suite is: one test in each of one project more than a group
 * holds. Each case runs the suite runner, with real Playwright, in its own Node
 * process as `test:e2e` does. It runs on a copy outside the source tree, because
 * lint and typecheck may be reading the tree at the same time.
 */
const support = resolve(import.meta.dirname, '../..');
const packages = resolve(support, '../../../../node_modules');

describe('E2eSuiteRunner', { timeout: 60_000 }, () => {
  let webDir: string;

  beforeEach(async () => {
    webDir = await mkdtemp(join(tmpdir(), 'dash-e2e-runner-fixture-'));
    await cp(join(support, 'e2e-runner-fixture'), webDir, { recursive: true });
    await symlink(support, join(webDir, 'support'));
    await symlink(packages, join(webDir, 'node_modules'));
    await writeFile(
      join(webDir, 'package.json'),
      JSON.stringify({
        type: 'module',
        imports: { '#support/*': './support/*' },
      }),
    );
  });

  afterEach(async () => {
    await rm(webDir, { recursive: true, force: true });
  });

  const run = (scenario: string) =>
    new Promise<{ status: unknown; output: string }>((done) => {
      execFile(
        process.execPath,
        [join(webDir, 'run-suite.ts')],
        {
          cwd: webDir,
          env: {
            ...e2eEnvironment,
            FORCE_COLOR: '0',
            DASH_E2E_FIXTURE_SCENARIO: scenario,
          },
        },
        (error, stdout, stderr) =>
          done({
            status: error === null ? 0 : error.code,
            output: stdout + stderr,
          }),
      );
    });

  const passed = (project: string) => new RegExp(`✓ +\\d+ \\[${project}\\]`);

  it('returns 0 when every group passes', async () => {
    const { status, output } = await run('all-pass');

    expect(status, output).toBe(0);
    expect(output).toMatch(passed('project-0'));
    expect(output).toMatch(passed('project-30'));
  });

  it('runs the later groups after one fails, and returns non-zero', async () => {
    const { status, output } = await run('first-group-fails');

    expect(status, output).toBe(1);
    expect(output).toMatch(/✘ +\d+ \[project-0\]/);
    expect(output).toMatch(passed('project-30'));
    expect(output).toContain('Failed e2e groups: 1\n');
  });

  it('returns non-zero when a group skips every test', async () => {
    const { status, output } = await run('second-group-skipped');

    expect(status, output).toBe(1);
    expect(output).toContain('e2e group 2 ran no tests');
    expect(output).toContain('Failed e2e groups: 2\n');
  });
});
