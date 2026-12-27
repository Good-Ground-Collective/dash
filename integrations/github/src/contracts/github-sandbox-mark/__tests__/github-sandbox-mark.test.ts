import { describe, expect, it, vi } from 'vitest';

import { LlmContextBodies } from '#src/__tests__/support/llm-context/llm-context-bodies.ts';
import { GithubSandboxMark } from '#src/contracts/github-sandbox-mark/github-sandbox-mark.ts';

const bodyLimit = 65_536;

class HostileBodies {
  /** A body of GitHub's longest length, `unit` over and over. */
  static filled(unit: string): string {
    return `sandbox ${unit.repeat(Math.ceil(bodyLimit / unit.length))}`.slice(
      0,
      bodyLimit,
    );
  }
}

describe('GithubSandboxMark', () => {
  it.each(['host', 'container'] as const)('reads %s', (mark) => {
    expect(GithubSandboxMark.of(LlmContextBodies.marked(mark))).toBe(mark);
  });

  it('reads a block that sits past 20,000 characters', () => {
    const body = `${'x'.repeat(30_000)}\n\n${LlmContextBodies.marked('host')}`;

    expect(GithubSandboxMark.of(body)).toBe('host');
  });

  it.each([
    ['no body', null],
    ['a body with no block', 'sandbox: host'],
    ['a block with no mark', LlmContextBodies.context('repository: acme/app')],
    ['another case', LlmContextBodies.marked('Host')],
    ['a boolean', LlmContextBodies.marked('true')],
    ['a list', LlmContextBodies.marked('[host]')],
    ['malformed yaml', LlmContextBodies.context('sandbox: "host')],
    [
      'a repeated key',
      LlmContextBodies.context('sandbox: host\nsandbox: host'),
    ],
    ['a block that is no mapping', LlmContextBodies.context('- sandbox: host')],
  ])('reads %s as unmarked', (_, body) => {
    expect(GithubSandboxMark.of(body)).toBeNull();
  });

  it('reads a value under an unknown tag as untagged, and writes nothing to the log', () => {
    const warned = vi.spyOn(process, 'emitWarning');

    expect(GithubSandboxMark.of(LlmContextBodies.marked('!made-up host'))).toBe(
      'host',
    );
    expect(
      GithubSandboxMark.of(LlmContextBodies.marked('!made-up secret')),
    ).toBeNull();
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it.each([
    ['unclosed details', HostileBodies.filled('<details>\n')],
    ['unpaired backticks', HostileBodies.filled('` `` ``` ')],
    ['one long line', `## sandbox${' '.repeat(bodyLimit)}x`],
    [
      'deep nesting',
      LlmContextBodies.context(`sandbox: ${'['.repeat(30_000)}`),
    ],
    [
      'an alias bomb',
      LlmContextBodies.context(
        `a: &a [1,1,1,1,1,1,1,1,1]\nb: &b [${'*a,'.repeat(9)}]\nc: [${'*b,'.repeat(9)}]\nsandbox: *a`,
      ),
    ],
  ])('reads %s as unmarked without failing', (_, body) => {
    expect(GithubSandboxMark.of(body)).toBeNull();
  });
});
