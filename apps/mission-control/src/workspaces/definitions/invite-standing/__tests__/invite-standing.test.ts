import { describe, expect, it } from 'vitest';

import { InviteStanding } from '#src/workspaces/definitions/invite-standing/invite-standing.ts';

const past = new Date(Date.now() - 1000);
const open = {
  id: '0198c000-0000-7000-8000-0000000000c1',
  workspaceId: '0198c000-0000-7000-8000-0000000000c2',
  role: 'member' as const,
  expiresAt: new Date(Date.now() + 60_000),
  usedAt: null,
  revokedAt: null,
};

describe('InviteStanding.requireOpen', () => {
  it('returns an open invite with everything it came with', () => {
    const named = { ...open, workspaceName: 'Analytical Engines' };

    expect(InviteStanding.requireOpen(named).workspaceName).toBe(
      'Analytical Engines',
    );
  });

  it.each([
    { invite: null, code: 'INVITE_UNKNOWN' },
    { invite: { ...open, usedAt: past }, code: 'INVITE_USED' },
    { invite: { ...open, revokedAt: past }, code: 'INVITE_REVOKED' },
    { invite: { ...open, expiresAt: past }, code: 'INVITE_EXPIRED' },
  ])('refuses with $code', ({ invite, code }) => {
    expect(() => InviteStanding.requireOpen(invite)).toThrow(
      expect.objectContaining({ code }),
    );
  });
});

describe('InviteStanding.refusalOf', () => {
  it('refuses nothing for an open invite', () => {
    expect(InviteStanding.refusalOf(open)).toBeNull();
  });

  it.each([
    { invite: null, code: 'INVITE_UNKNOWN' },
    { invite: { ...open, expiresAt: past }, code: 'INVITE_EXPIRED' },
    { invite: { ...open, usedAt: past, expiresAt: past }, code: 'INVITE_USED' },
    {
      invite: { ...open, revokedAt: past, expiresAt: past },
      code: 'INVITE_REVOKED',
    },
  ])('answers $code', ({ invite, code }) => {
    expect(InviteStanding.refusalOf(invite)).toMatchObject({ code });
  });
});
