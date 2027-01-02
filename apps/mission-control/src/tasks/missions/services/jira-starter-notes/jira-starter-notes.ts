import { z } from 'zod';

import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { JiraRequesterAccounts } from '#src/connections/repositories/jira-requester-accounts/jira-requester-accounts.ts';
import type { MissionObjective } from '#src/tasks/missions/contracts/mission-objective.ts';
import { UnmatchedStarterNote } from '#src/tasks/missions/definitions/unmatched-starter-note/unmatched-starter-note.ts';

const storedJiraStarterNotesPropsSchema = z.object({
  accounts: z.custom<JiraRequesterAccounts>(),
  people: z.custom<PersonNames>(),
});

export interface JiraStarterNotes {
  /**
   * The lines a chat's first message adds about who started it: one naming them when the
   * objective is on a Jira site where Dash doesn't know their account, otherwise none.
   */
  linesFor(props: {
    workspaceId: string;
    userId: string;
    objective: Pick<MissionObjective, 'provider' | 'site'>;
  }): Promise<string[]>;
}

export class StoredJiraStarterNotes implements JiraStarterNotes {
  private readonly props: z.output<typeof storedJiraStarterNotesPropsSchema>;

  constructor(props: z.input<typeof storedJiraStarterNotesPropsSchema>) {
    this.props = storedJiraStarterNotesPropsSchema.parse(props);
  }

  async linesFor(props: {
    workspaceId: string;
    userId: string;
    objective: Pick<MissionObjective, 'provider' | 'site'>;
  }): Promise<string[]> {
    const { workspaceId, userId, objective } = props;
    const { provider, site } = objective;
    if (provider !== 'jira' || site === null) {
      return [];
    }
    const accountId = await this.props.accounts.accountIdOf({
      workspaceId,
      userId,
      site,
    });
    if (accountId !== null) {
      return [];
    }

    const person = (await this.props.people.named([userId])).get(userId);
    return person === undefined ? [] : UnmatchedStarterNote.of(person.name);
  }
}
