import { describe, expect, it } from 'vitest';

import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';

describe('ClaudeProcessConfig.fromEnvironment', () => {
  it('reads CLAUDE_PID as the process ID', () => {
    expect(
      ClaudeProcessConfig.fromEnvironment({ CLAUDE_PID: '4242' }).claudePid,
    ).toBe(4242);
  });

  it.each([
    ['is not set', undefined],
    ['is empty', ''],
    ['is zero', '0'],
    ['is negative', '-3'],
    ['has a decimal point', '12.5'],
    ['has other characters', '12abc'],
    ['is written in exponent form', '1e3'],
    ['has too many digits', '12345678901'],
  ])('has no process when CLAUDE_PID %s', (_case, value) => {
    expect(
      ClaudeProcessConfig.fromEnvironment({ CLAUDE_PID: value }).claudePid,
    ).toBeUndefined();
  });
});
