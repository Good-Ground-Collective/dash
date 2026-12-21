import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';

const sdkManifestSchema = z.object({
  version: z.string(),
  claudeCodeVersion: z.string(),
});
const ownManifestSchema = z.object({ version: z.string() });

class InstalledSdk {
  core(): string {
    const entry = createRequire(import.meta.url).resolve(
      '@anthropic-ai/claude-agent-sdk/core',
    );
    return readFileSync(entry, 'utf8');
  }

  manifest(): z.infer<typeof sdkManifestSchema> {
    const entry = createRequire(import.meta.url).resolve(
      '@anthropic-ai/claude-agent-sdk/core',
    );
    const raw = readFileSync(join(dirname(entry), 'package.json'), 'utf8');
    return sdkManifestSchema.parse(JSON.parse(raw));
  }
}

describe('runnerConfig', () => {
  it('names the installed SDK version', () => {
    expect(runnerConfig.sdkVersion).toBe(new InstalledSdk().manifest().version);
  });

  it('uses a minimum the installed SDK states it needs', () => {
    expect(new InstalledSdk().core()).toContain(
      `${runnerConfig.minimumClaudeVersion} or newer`,
    );
  });

  it('does not set a minimum newer than the Claude Code the SDK ships', () => {
    const shipped = new InstalledSdk().manifest().claudeCodeVersion;
    const order = (version: string): number[] => version.split('.').map(Number);
    const [min, bundled] = [
      order(runnerConfig.minimumClaudeVersion),
      order(shipped),
    ];
    const newer = min.findIndex((part, i) => part !== bundled[i]);

    expect(newer === -1 || (min[newer] ?? 0) < (bundled[newer] ?? 0)).toBe(
      true,
    );
  });

  it('names the version in the package manifest', () => {
    const raw = readFileSync(
      new URL('../../../../../package.json', import.meta.url),
      'utf8',
    );

    expect(runnerConfig.runnerVersion).toBe(
      ownManifestSchema.parse(JSON.parse(raw)).version,
    );
  });
});
