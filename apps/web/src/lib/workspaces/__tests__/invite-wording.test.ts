import { describe, expect, it } from 'vitest';
import { inviteWording } from '#lib/workspaces/invite-wording.ts';

const now = new Date('2026-12-25T12:00:00.000Z');
const hour = 60 * 60 * 1000;

describe('InviteWording', () => {
  it.each([
    [7 * 24 * hour, 'Expires in 7 days'],
    [6 * 24 * hour + 23 * hour, 'Expires in 6 days'],
    [24 * hour, 'Expires in 1 day'],
    [23 * hour + 59 * 60 * 1000, 'Expires in 23 hours'],
    [hour, 'Expires in 1 hour'],
    [59 * 60 * 1000, 'Expires in under an hour'],
    [0, 'Expired'],
  ])('words %i ms left as %s', (left, wording) => {
    expect(
      inviteWording.expiry(new Date(now.getTime() + left).toISOString(), now),
    ).toBe(wording);
  });

  it('names each role', () => {
    expect(inviteWording.role('owner')).toBe('Owner');
    expect(inviteWording.role('member')).toBe('Member');
  });

  it('puts the token in the link’s fragment', () => {
    expect(
      inviteWording.link({ origin: 'https://dash.test', token: 'made-up' }),
    ).toBe('https://dash.test/invite#made-up');
  });
});
