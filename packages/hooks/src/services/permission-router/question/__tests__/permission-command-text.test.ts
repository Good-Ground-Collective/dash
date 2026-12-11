import { describe, expect, it } from 'vitest';

import { PermissionCommandText } from '#src/services/permission-router/question/permission-command-text.js';

describe('PermissionCommandText', () => {
  it('shows a Bash command verbatim, with its spaces and line breaks', () => {
    const command = 'git commit -m "a  b"\n  && echo done ';

    expect(
      PermissionCommandText.of({ toolName: 'Bash', toolInput: { command } }),
    ).toEqual({
      fits: true,
      text: command,
    });
  });

  it('does not show a Bash command longer than the wire allows, rather than cut it', () => {
    expect(
      PermissionCommandText.of({
        toolName: 'Bash',
        toolInput: { command: 'a'.repeat(8001) },
      }),
    ).toEqual({ fits: false });
  });

  it('does not show a Bash command that asks to run with the sandbox off, which the card could not say', () => {
    expect(
      PermissionCommandText.of({
        toolName: 'Bash',
        toolInput: { command: 'ls', dangerouslyDisableSandbox: true },
      }),
    ).toEqual({ fits: false });
  });

  it.each([false, undefined])(
    'shows a Bash command whose dangerouslyDisableSandbox is %s',
    (flag) => {
      expect(
        PermissionCommandText.of({
          toolName: 'Bash',
          toolInput: { command: 'ls', dangerouslyDisableSandbox: flag ?? null },
        }),
      ).toEqual({ fits: true, text: 'ls' });
    },
  );

  it('shows a Bash command of exactly the limit', () => {
    expect(
      PermissionCommandText.of({
        toolName: 'Bash',
        toolInput: { command: 'a'.repeat(8000) },
      }).fits,
    ).toBe(true);
  });

  it.each([
    ['file_path', '/etc/hosts'],
    ['url', 'https://example.com/a'],
    ['pattern', 'TODO'],
  ])('shows the %s alone when it is the whole input', (key, value) => {
    expect(
      PermissionCommandText.of({
        toolName: 'Tool',
        toolInput: { [key]: value },
      }),
    ).toEqual({ fits: true, text: value });
  });
});

describe('PermissionCommandText other tools', () => {
  it('shows all the input as JSON when there is more than one field, so nothing approved is hidden', () => {
    const result = PermissionCommandText.of({
      toolName: 'Write',
      toolInput: { file_path: '/a', content: 'secret' },
    });

    expect(result).toMatchObject({ fits: true });
    expect(result.fits && result.text).toContain('"content": "secret"');
  });

  it('shows an empty input as an empty object, never as nothing', () => {
    expect(
      PermissionCommandText.of({ toolName: 'Tool', toolInput: {} }),
    ).toEqual({
      fits: true,
      text: '{}',
    });
  });

  it('does not show other over-long input, rather than cut it', () => {
    expect(
      PermissionCommandText.of({
        toolName: 'Write',
        toolInput: { content: 'x'.repeat(9000) },
      }),
    ).toEqual({ fits: false });
  });

  it('does not show an over-long main input either', () => {
    expect(
      PermissionCommandText.of({
        toolName: 'Read',
        toolInput: { file_path: `/${'x'.repeat(8000)}` },
      }),
    ).toEqual({ fits: false });
  });
});
