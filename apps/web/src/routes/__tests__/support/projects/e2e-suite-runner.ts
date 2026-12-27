import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { E2eCoverage } from './e2e-coverage.ts';
import { E2eListError } from './e2e-group-errors.ts';
import { E2eGroups } from './e2e-groups.ts';
import { E2eReport } from './e2e-report.ts';

const propsSchema = z.object({
  webDir: z.string(),
  env: z.record(z.string(), z.string().optional()),
});

/** Runs the e2e suite a group of projects at a time. */
export class E2eSuiteRunner {
  private readonly webDir: string;
  private readonly env: NodeJS.ProcessEnv;
  private stopped = false;

  constructor(props: z.input<typeof propsSchema>) {
    const { webDir, env } = propsSchema.parse(props);
    this.webDir = webDir;
    this.env = env;
  }

  /**
   * The exit code of a run. Arguments go straight to `playwright test`.
   * Without them, the groups are checked against the full suite and then each
   * runs, whether or not an earlier one failed.
   */
  async run(args: readonly string[]): Promise<number> {
    if (args.length > 0) {
      return this.playwright(args, this.env);
    }

    const scratch = await mkdtemp(join(tmpdir(), 'dash-e2e-'));

    try {
      return await this.runGroups(scratch);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  private async runGroups(scratch: string): Promise<number> {
    const suite = await this.list(join(scratch, 'suite.json'), undefined);
    const groups = E2eGroups.of(suite.projects);
    const listings: E2eReport[] = [];

    for (const [index, group] of groups.entries()) {
      listings.push(
        await this.list(join(scratch, `list-${index}.json`), group),
      );
    }

    E2eCoverage.verify(suite, listings);
    console.log(
      `${suite.tests.length} tests in ${suite.projects.length} projects, each in exactly one of ${groups.length} groups`,
    );
    await rm(join(this.webDir, 'test-results'), {
      recursive: true,
      force: true,
    });

    const failed: number[] = [];

    for (const [index, group] of groups.entries()) {
      if (this.stopped) {
        return 1;
      }

      console.log(
        `\ne2e group ${index + 1} of ${groups.length}: ${group.join(', ')}`,
      );

      if (!(await this.passes(scratch, index + 1, group))) {
        failed.push(index + 1);
      }
    }

    if (failed.length > 0) {
      console.error(`\nFailed e2e groups: ${failed.join(', ')}`);
    }

    return failed.length > 0 || this.stopped ? 1 : 0;
  }

  /** A group passes only if Playwright exits cleanly and its report shows tests that ran. */
  private async passes(
    scratch: string,
    number: number,
    group: readonly string[],
  ): Promise<boolean> {
    const reportFile = join(scratch, `run-${number}.json`);
    const status = await this.playwright(
      [`--output=${join('test-results', `group-${number}`)}`],
      {
        ...this.env,
        DASH_E2E_GROUP: group.join(','),
        DASH_E2E_GROUP_REPORT: reportFile,
      },
    );

    if (status !== 0) {
      console.error(`e2e group ${number} exited with status ${status}`);
      return false;
    }

    const report = await readFile(reportFile, 'utf8').catch(() => undefined);

    if (report === undefined || new E2eReport({ json: report }).ran === 0) {
      console.error(`e2e group ${number} ran no tests`);
      return false;
    }

    return true;
  }

  private async list(
    reportFile: string,
    group: readonly string[] | undefined,
  ): Promise<E2eReport> {
    const status = await this.playwright(
      ['--list', '--reporter=json'],
      {
        ...this.env,
        DASH_E2E_GROUP: group?.join(','),
        DASH_E2E_GROUP_REPORT: undefined,
        PLAYWRIGHT_JSON_OUTPUT_NAME: reportFile,
      },
      'ignore',
    );
    const report = await readFile(reportFile, 'utf8').then(
      (json) => new E2eReport({ json }),
      () => undefined,
    );

    if (status !== 0 || report === undefined) {
      throw new E2eListError(
        report?.errors.join('\n') ?? `Playwright exited with status ${status}`,
      );
    }

    return report;
  }

  /**
   * The exit status of `playwright test`, non-zero when a signal ended it. An
   * interrupt from the terminal already reaches Playwright, so only a
   * termination is passed on.
   */
  private playwright(
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    stdout: 'inherit' | 'ignore' = 'inherit',
  ): Promise<number> {
    const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
    const child = spawn(process.execPath, [cli, 'test', ...args], {
      cwd: this.webDir,
      env,
      stdio: ['inherit', stdout, 'inherit'],
    });
    const stop = (signal: NodeJS.Signals): void => {
      this.stopped = true;

      if (signal === 'SIGTERM') {
        child.kill(signal);
      }
    };

    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);

    return new Promise<number>((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', (code) => resolve(code ?? 1));
    }).finally(() => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    });
  }
}
