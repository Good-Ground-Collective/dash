import type { TrackerSnapshot } from '@dash/integrations-core';

import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

/** Reads of GitHub Projects whose tickets take priority from a Severity field. */
export class GithubSeverityReads {
  /**
   * One epic in each owner's Project, or in several owners' Projects in the order listed, holding
   * one ticket whose Severity is High. The issues are in a repository neither owner has.
   * The Projects' addresses are an organization's unless `ownerPath` says a user's.
   */
  static of(
    placements: Record<string, string[]>,
    ownerPath: 'orgs' | 'users' = 'orgs',
  ): TrackerSnapshot {
    const { initiative, epic, ticket } = ObjectivesFixtures;
    const owners = [...new Set(Object.values(placements).flat())];
    return {
      initiatives: owners.map((owner) =>
        initiative({
          externalId: `PVT_${owner}`,
          title: owner,
          url: `https://github.com/${ownerPath}/${owner}/projects/1`,
        }),
      ),
      epics: Object.entries(placements).map(([ticketId, projectOwners]) =>
        epic({
          externalId: `E_${ticketId}`,
          initiativeIds: projectOwners.map((owner) => `PVT_${owner}`),
        }),
      ),
      tickets: Object.keys(placements).map((ticketId) =>
        ticket({
          externalId: ticketId,
          epicId: `E_${ticketId}`,
          position: 0,
          url: `https://github.com/elsewhere/app/issues/${ticketId}`,
          priorityRaw: 'High',
          priorityFieldId: 'Severity',
        }),
      ),
      activity: [],
      truncated: false,
    };
  }
}
