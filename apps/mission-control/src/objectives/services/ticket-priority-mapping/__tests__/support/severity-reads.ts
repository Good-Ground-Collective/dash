import type { Ticket, TrackerSnapshot } from '@dash/integrations-core';

import {
  type JiraReconciling,
  jiraSiteId,
} from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  adaId,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

/** Reads of a Jira site whose tickets take priority from a Severity field. */
export class SeverityReads {
  static readonly FIELD = { id: 'customfield_1', name: 'Severity' };

  static readonly NBND = {
    userId: adaId,
    connectionId: jiraSiteId,
    scopeNodeId: 'NBND',
  };

  /** A read of one epic whose tickets carry the given priority values, by issue key. */
  static of(
    values: Record<string, Pick<Ticket, 'priorityRaw' | 'priorityFieldId'>>,
  ): TrackerSnapshot {
    const { epic, ticket } = ObjectivesFixtures;
    return {
      initiatives: [],
      epics: [epic({ externalId: 'E1', initiativeIds: [] })],
      tickets: Object.entries(values).map(([key, value], position) =>
        ticket({
          externalId: key,
          epicId: 'E1',
          position,
          priority: 'P3',
          url: `https://acme.atlassian.net/browse/${key}`,
          ...value,
        }),
      ),
      activity: [],
      truncated: false,
    };
  }

  static priorities(jira: JiraReconciling) {
    return jira
      .stored()
      ?.records.tickets.map(({ nodeId, priority }) => [nodeId, priority]);
  }

  /** Ada maps NBND's priority to the Severity field. */
  static async choose(jira: JiraReconciling): Promise<void> {
    await jira.fieldMappings.setChoice({
      ...SeverityReads.NBND,
      setting: 'field',
      kind: 'priority',
      field: SeverityReads.FIELD,
    });
  }
}
