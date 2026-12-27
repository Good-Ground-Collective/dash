import { e2eEnvironment } from '#support/config/e2e-environment.ts';
import { E2eSuiteRunner } from '#support/projects/e2e-suite-runner.ts';

const runner = new E2eSuiteRunner({
  webDir: import.meta.dirname,
  env: e2eEnvironment,
});

process.exitCode = await runner.run([]);
