import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);

const bundleScript = fileURLToPath(new URL('../bundle.ts', import.meta.url));

/** Builds the runner bundle into scratch folders and runs it from one with no node_modules above it. */
class ScratchBundles {
  private folder = '';

  get root(): string {
    return this.folder;
  }

  async create(): Promise<void> {
    this.folder = await mkdtemp(path.join(tmpdir(), 'runner-bundle-'));
  }

  async remove(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true });
  }

  async build(name: string): Promise<string> {
    const outfile = path.join(this.folder, name, 'runner.mjs');
    await run(process.execPath, [bundleScript, outfile]);

    return outfile;
  }

  async sha256(file: string): Promise<string> {
    return createHash('sha256')
      .update(await readFile(file))
      .digest('hex');
  }

  startRunner(
    file: string,
    stdin: string,
  ): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [file], {
        cwd: path.dirname(file),
        env: { AGENTIC_STATE_DIR: this.folder },
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        resolve({ code, stderr });
      });
      child.stdin.end(stdin);
    });
  }
}

const bundles = new ScratchBundles();

beforeAll(async () => {
  await bundles.create();
});

afterAll(async () => {
  await bundles.remove();
});

describe('runner bundle', () => {
  it('is byte-identical across two builds', async () => {
    const first = await bundles.build('first');
    const second = await bundles.build('second');

    expect(await bundles.sha256(second)).toBe(await bundles.sha256(first));
  }, 60_000);

  it('holds no path from the machine that built it', async () => {
    const bundle = await readFile(await bundles.build('paths'), 'utf8');

    expect(bundle).not.toContain(bundles.root);
    expect(bundle).not.toContain(process.cwd());
  }, 60_000);

  it('runs without node_modules and exits 2 on a bad start line', async () => {
    const bundle = await bundles.build('standalone');
    const { code, stderr } = await bundles.startRunner(bundle, 'not json\n');

    expect(stderr).toContain('Invalid start line');
    expect(code).toBe(2);
  }, 60_000);
});
