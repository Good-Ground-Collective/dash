import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

const requireBanner = [
  "import { createRequire as dashCreateRequire } from 'node:module';",
  'const require = dashCreateRequire(import.meta.url);',
].join('\n');

/** Bundles the runner into one ESM file that runs without node_modules, so two builds of one commit are byte-identical. */
class RunnerBundle {
  async bundle(outfile: string): Promise<string> {
    await build({
      absWorkingDir: packageRoot,
      entryPoints: ['src/main.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      legalComments: 'none',
      sourcemap: false,
      banner: { js: requireBanner },
      logLevel: 'warning',
    });

    return createHash('sha256')
      .update(await readFile(outfile))
      .digest('hex');
  }
}

const outfile = path.resolve(
  packageRoot,
  process.argv[2] ?? 'dist/dash-bench-runner.mjs',
);
const sha256 = await new RunnerBundle().bundle(outfile);
process.stdout.write(`${sha256}  ${outfile}\n`);
