import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runnerConfig } from '#src/config/runner-config.ts';

const sdkManifestSchema = z.object({
  version: z.string(),
  claudeCodeVersion: z.string(),
});
const ownManifestSchema = z.object({ version: z.string() });

class InstalledSdk {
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

  it('uses the Claude Code version the installed SDK ships as the minimum', () => {
    expect(runnerConfig.minimumClaudeVersion).toBe(
      new InstalledSdk().manifest().claudeCodeVersion,
    );
  });

  it('names the version in the package manifest', () => {
    const raw = readFileSync(
      new URL('../../../package.json', import.meta.url),
      'utf8',
    );

    expect(runnerConfig.runnerVersion).toBe(
      ownManifestSchema.parse(JSON.parse(raw)).version,
    );
  });
});
