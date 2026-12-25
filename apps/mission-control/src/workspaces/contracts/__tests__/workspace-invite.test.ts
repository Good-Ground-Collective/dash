import { describe, expect, it } from 'vitest';

import { inviteBeginSchema } from '#src/workspaces/contracts/workspace-invite.ts';

const begin = { token: 'link', name: 'Grace Hopper' };

describe('inviteBeginSchema', () => {
  it('trims and lowercases an email before checking it', () => {
    expect(
      inviteBeginSchema.parse({ ...begin, email: '  Grace@Example.COM ' })
        .email,
    ).toBe('grace@example.com');
  });

  it('refuses a malformed email', () => {
    expect(
      inviteBeginSchema.safeParse({ ...begin, email: ' grace.example.com ' })
        .success,
    ).toBe(false);
  });
});
