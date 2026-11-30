import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { z } from 'zod';

const pluginPackageSchema = z.object({
  dependencies: z.object({ '@good-ground-collective/dash-hooks': z.string() }),
});

export const pluginRoot = fileURLToPath(
  new URL('../../../../../plugins/dash-heartbeats', import.meta.url),
);

const launcherScript = path.join(pluginRoot, 'scripts', 'dash-hooks.sh');
const hooksPackage = '@good-ground-collective/dash-hooks';
const dashHooksStub = '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$STUB_RECORD"\n';
const npmStub =
  '#!/bin/sh\nprintf \'npm %s\\n\' "$*" >> "$STUB_RECORD"\nexit "${STUB_NPM_EXIT:-0}"\n';

/**
 * A throwaway plugin data directory plus a `PATH` holding stub `dash-hooks` and `npm` executables
 * that record what they are called with, so the real launcher script runs without a network or any
 * installed plugin.
 */
export class PluginLauncherSandbox {
  readonly directory = mkdtempSync(path.join(tmpdir(), 'dash-launcher-'));
  readonly record = path.join(this.directory, 'record.txt');
  readonly pluginData = path.join(this.directory, 'plugin-data');
  readonly binDirectory = path.join(this.directory, 'bin');
  readonly stamp = path.join(this.pluginData, 'refresh.stamp');

  /** Stub executables on `PATH` and in the plugin's installed `.bin`. */
  async prepare(): Promise<void> {
    const installedBin = path.join(this.pluginData, 'node_modules', '.bin');
    await mkdir(installedBin, { recursive: true });
    await mkdir(this.binDirectory, { recursive: true });
    await this.writeExecutable(
      path.join(installedBin, 'dash-hooks'),
      dashHooksStub,
    );
    await this.writeExecutable(
      path.join(this.binDirectory, 'dash-hooks'),
      dashHooksStub,
    );
    await this.writeExecutable(path.join(this.binDirectory, 'npm'), npmStub);
  }

  /** Marks `version` as the installed dash-hooks and the plugin's current `package.json` as already installed. */
  async installDashHooks(version: string): Promise<void> {
    const packageDirectory = path.join(
      this.pluginData,
      'node_modules',
      hooksPackage,
    );
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(
      path.join(packageDirectory, 'package.json'),
      JSON.stringify({ name: hooksPackage, version }),
    );
    await copyFile(
      path.join(pluginRoot, 'package.json'),
      path.join(this.pluginData, 'package.json'),
    );
  }

  /** The newest dash-hooks version the plugin's pin allows. */
  async pinnedVersion(): Promise<string> {
    const manifest = pluginPackageSchema.parse(
      JSON.parse(await readFile(path.join(pluginRoot, 'package.json'), 'utf8')),
    );
    return manifest.dependencies[hooksPackage].replace(/^\^/, '');
  }

  /** Writes a refresh stamp last touched `minutes` ago. */
  async stampAged(minutes: number): Promise<void> {
    await writeFile(this.stamp, '');
    const touchedAt = new Date(Date.now() - minutes * 60_000);
    await utimes(this.stamp, touchedAt, touchedAt);
  }

  async stampTime(): Promise<number> {
    return (await stat(this.stamp)).mtimeMs;
  }

  /** Runs the real launcher script with `args`; rejects if it exits non-zero. */
  async run(args: string[], env: Record<string, string> = {}): Promise<void> {
    await promisify(execFile)(launcherScript, args, {
      env: {
        PATH: `${this.binDirectory}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        CLAUDE_PLUGIN_DATA: this.pluginData,
        STUB_RECORD: this.record,
        ...env,
      },
    });
  }

  /** Waits for a background refresh to release the install lock. */
  async settle(): Promise<void> {
    const lock = path.join(this.pluginData, 'install.lock');
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const held = await stat(lock).then(
        () => true,
        () => false,
      );
      if (!held) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async received(): Promise<string[]> {
    const text = await readFile(this.record, 'utf8').catch(() => '');
    return text.split('\n').filter((line) => line !== '');
  }

  async npmCalls(): Promise<string[]> {
    return (await this.received()).filter((line) => line.startsWith('npm '));
  }

  async hookCalls(): Promise<string[]> {
    return (await this.received()).filter((line) => !line.startsWith('npm '));
  }

  async remove(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true });
  }

  private async writeExecutable(file: string, contents: string): Promise<void> {
    await writeFile(file, contents);
    await chmod(file, 0o755);
  }
}
