import { describe, expect, it } from 'vitest';
import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';

describe('PermissionWording', () => {
  it('names the card and its request after the agent and the tool', () => {
    expect(PermissionWording.label('otter')).toBe(
      'Permission request from otter',
    );
    expect(PermissionWording.heading({ agent: 'otter', tool: 'Bash' })).toBe(
      'otter wants to run Bash',
    );
  });

  it('offers no choice beyond the one run', () => {
    expect([PermissionWording.ALLOW, PermissionWording.DENY]).toEqual([
      'Allow once',
      'Deny',
    ]);
    expect(PermissionWording.SCOPE).toContain('one run only');
  });

  it('sums up the choice so far', () => {
    expect(PermissionWording.summary(null)).toBe('Choose Allow once or Deny.');
    expect(PermissionWording.summary('allow')).toBe('Allow once');
    expect(PermissionWording.summary('deny')).toBe('Deny');
  });
});
