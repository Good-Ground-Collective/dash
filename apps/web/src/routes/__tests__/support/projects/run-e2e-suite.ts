import { resolve } from 'node:path';
import { e2eEnvironment } from '#support/config/e2e-environment.ts';
import { E2eSuiteRunner } from './e2e-suite-runner.ts';

const runner = new E2eSuiteRunner({
  webDir: resolve(import.meta.dirname, '../../../../..'),
  env: e2eEnvironment,
});

process.exitCode = await runner.run(process.argv.slice(2));
