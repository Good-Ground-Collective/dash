import { describe, expect, it } from 'vitest';

import { HookArgumentParser } from '#src/contracts/hook-argument-parser.js';

describe('HookArgumentParser', () => {
  it('defaults to Claude Code so existing installs keep working', () => {
    expect(HookArgumentParser.parse(['stop'])).toEqual({
      command: 'stop',
      harness: 'claude-code',
    });
  });

  it.each([
    [['stop', '--harness', 'codex']],
    [['--harness', 'codex', 'stop']],
    [['stop', '--harness=codex']],
  ])('reads the harness flag from %j', (args) => {
    expect(HookArgumentParser.parse(args)).toEqual({
      command: 'stop',
      harness: 'codex',
    });
  });

  it('rejects a harness it does not know', () => {
    expect(() =>
      HookArgumentParser.parse(['stop', '--harness', 'vim']),
    ).toThrow();
  });

  it('finds the event even when the harness is one it does not know', () => {
    expect(HookArgumentParser.command(['--harness', 'vim', 'stop'])).toBe(
      'stop',
    );
  });
});
