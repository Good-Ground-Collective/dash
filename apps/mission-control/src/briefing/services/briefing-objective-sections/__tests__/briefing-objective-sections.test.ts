import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { BriefingObjectiveSections } from '#src/briefing/services/briefing-objective-sections/briefing-objective-sections.ts';
import {
  JiraReconciling,
  jiraSiteId,
} from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';

describe('BriefingObjectiveSections Jira work', () => {
  const objectives = ObjectivesAssembly.assemble({
    connections: ObjectivesAssembly.overlaid({
      connections: [
        {
          connectionId: jiraSiteId,
          provider: 'jira',
          accountLogin: 'Ada Example',
          site: 'acme.atlassian.net',
          lastSyncedAt: fixedNow.toISOString(),
          lastAttemptedAt: fixedNow.toISOString(),
          lastError: null,
          truncated: false,
          droppedKeys: [],
          records: InMemoryObjectiveRecords.readOf(JiraReconciling.snapshot()),
        },
      ],
      overlays: new Map(),
    }),
    statuses: ['active'],
    now: fixedNow,
  });

  it('keeps followed Jira ideas and epics, each naming Jira as its source and linking to its page', () => {
    const initiatives = BriefingObjectiveSections.initiatives(objectives);

    expect(
      initiatives.flatMap(({ initiative, epics }) =>
        [initiative, ...epics].map(({ kind, provider, title, url }) => ({
          kind,
          provider,
          title,
          url,
        })),
      ),
    ).toEqual([
      {
        kind: 'initiative',
        provider: 'jira',
        title: 'Faster onboarding',
        url: 'https://acme.atlassian.net/browse/IDEA-1',
      },
      {
        kind: 'epic',
        provider: 'jira',
        title: 'Guided setup',
        url: 'https://acme.atlassian.net/browse/DL-11',
      },
      {
        kind: 'epic',
        provider: 'jira',
        title: 'Standalone epic',
        url: 'https://acme.atlassian.net/browse/DL-12',
      },
    ]);
  });
});
