import { describe, expect, it } from 'vitest';

import { HarnessVersions } from '#src/benches/definitions/harness-versions/harness-versions.ts';

describe('HarnessVersions.isBehind', () => {
  it.each([
    ['2.0.5', '2.1.0', true],
    ['2.1.0', '2.1.0', false],
    ['2.2.0', '2.1.9', false],
    ['0.9.0', '0.10.0', true],
    ['2.1', '2.1.1', true],
    ['1.0.0-beta.2', '1.0.0', true],
    ['1.0.0', '1.0.0-beta.2', false],
    ['codex-cli 0.46.0', 'rust-v0.47.0', true],
  ])('compares %s with the latest %s', (installed, latest, behind) => {
    expect(HarnessVersions.isBehind({ installed, latest })).toBe(behind);
  });

  it('says nothing when either side holds no version', () => {
    expect(
      HarnessVersions.isBehind({ installed: 'nightly', latest: '1.0.0' }),
    ).toBeNull();
  });
});

describe('HarnessVersions.versionIn', () => {
  it('finds the version in a release tag', () => {
    expect(HarnessVersions.versionIn('rust-v0.46.0')).toBe('0.46.0');
    expect(HarnessVersions.versionIn('latest')).toBeNull();
  });
});
