import { describe, expect, it } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';

const logins = new LinkedLogins({
  linkedAccounts: LinkedGithubAccounts.of({ ada: 'Ada-Example' }),
});

describe('LinkedLogins', () => {
  it('answers the person’s GitHub login as it is stored', async () => {
    await expect(logins.githubLoginOf({ userId: 'ada' })).resolves.toBe(
      'Ada-Example',
    );
  });

  it('answers null for a person who linked no GitHub account', async () => {
    await expect(logins.githubLoginOf({ userId: 'grace' })).resolves.toBeNull();
  });
});
