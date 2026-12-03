import { describe, expect, it } from 'vitest';

import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';

describe('GithubGuestCheckRecords readable', () => {
  it.each([
    {
      name: 'both reads are readable',
      runs: 'read',
      statuses: 'read',
      unreadable: false,
    },
    {
      name: 'GitHub no longer has the commit',
      runs: 'absent',
      statuses: 'absent',
      unreadable: false,
    },
    {
      name: 'everything is refused',
      runs: 'refused',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are refused beside readable statuses',
      runs: 'refused',
      statuses: 'read',
      unreadable: true,
    },
    {
      name: 'the check runs are absent beside readable statuses',
      runs: 'absent',
      statuses: 'read',
      unreadable: true,
    },
    {
      name: 'the check runs are absent beside refused statuses',
      runs: 'absent',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are readable beside refused statuses',
      runs: 'read',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are readable beside absent statuses',
      runs: 'read',
      statuses: 'absent',
      unreadable: false,
    },
  ] as const)(
    'when $name, the checks are unreadable: $unreadable',
    ({ runs, statuses, unreadable }) => {
      expect(GithubGuestCheckRecords.readable({ runs, statuses })).toBe(
        !unreadable,
      );
    },
  );
});
