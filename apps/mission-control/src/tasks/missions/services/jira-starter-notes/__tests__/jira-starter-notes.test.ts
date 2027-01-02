import { describe, expect, it } from 'vitest';

import { InMemoryJiraPeople } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-people.ts';
import { StoredJiraStarterNotes } from '#src/tasks/missions/services/jira-starter-notes/jira-starter-notes.ts';

const site = 'acme.atlassian.net';
const starter = { workspaceId: 'workspace', userId: 'ada' };

class Starter {
  /** A person whose name is Ada and who has connected no Jira site. */
  static named(): InMemoryJiraPeople {
    const people = new InMemoryJiraPeople();
    people.names.set(starter.userId, 'Ada');
    return people;
  }

  static linesFor(
    people: InMemoryJiraPeople,
    provider: 'jira' | 'github' = 'jira',
  ) {
    return new StoredJiraStarterNotes({ accounts: people, people }).linesFor({
      ...starter,
      objective: { provider, site: provider === 'jira' ? site : null },
    });
  }
}

describe('StoredJiraStarterNotes', () => {
  it('names a starter whose account on the site is unknown', async () => {
    await expect(Starter.linesFor(Starter.named())).resolves.toEqual([
      expect.stringContaining('"Ada"'),
    ]);
  });

  it('adds nothing when the account is known', async () => {
    const people = Starter.named();
    people.connect({ ...starter, site, accountId: 'account' });

    await expect(Starter.linesFor(people)).resolves.toEqual([]);
  });

  it('adds nothing for a GitHub objective', async () => {
    await expect(Starter.linesFor(Starter.named(), 'github')).resolves.toEqual(
      [],
    );
  });
});
