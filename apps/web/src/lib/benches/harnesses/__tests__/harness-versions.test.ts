import { describe, expect, it } from 'vitest';
import { HarnessVersions } from '#lib/benches/harnesses/harness-versions.ts';

describe('HarnessVersions.isBehind', () => {
  const behind = (installed: string, latest: string) =>
    HarnessVersions.isBehind({ installed, latest });

  it('orders numerically, not as text', () => {
    expect(behind('2.2.0', '2.10.0')).toBe(true);
    expect(behind('2.10.0', '2.2.0')).toBe(false);
  });

  it('treats equivalent forms as equal', () => {
    expect(behind('0.46', '0.46.0')).toBe(false);
    expect(behind('v0.46.0', '0.46.0')).toBe(false);
  });

  it('puts a pre-release before its release', () => {
    expect(behind('1.0.0-beta.2', '1.0.0')).toBe(true);
    expect(behind('1.0.0', '1.0.0-beta.2')).toBe(false);
  });

  it('does not know when either is not a version', () => {
    expect(behind('nightly', '1.0.0')).toBeNull();
    expect(behind('1.0.0', 'latest')).toBeNull();
  });
});
