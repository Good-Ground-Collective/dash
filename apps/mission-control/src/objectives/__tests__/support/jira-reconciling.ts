import type {
  FollowedWorkFieldMapping,
  FollowedWorkTracker,
  TrackerSnapshot,
} from '@dash/integrations-core';

import { InMemoryGithubProjectFollowRepository } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryFieldMappings } from '#src/objectives/__tests__/support/field-mappings/in-memory-field-mappings.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { JiraConnectionTracker } from '#src/objectives/services/connection-tracker/jira-connection-tracker.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { StoredTicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { InMemoryTrackerMappedRowRepository } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapped-row-repository.ts';
import { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import { TrackedObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

export const jiraSiteId = '10000000-0000-4000-8000-0000000000a1';

const jiraCredentials = {
  site: 'acme.atlassian.net',
  email: 'ada@example.com',
  token: 'synthetic-token',
};

/** A followed-work tracker that answers with a set snapshot, or fails, and records what it was asked to read. */
export class FakeFollowedWorkTracker implements FollowedWorkTracker {
  readonly reads: {
    site: string;
    email: string;
    token: string;
    followedKeys: readonly string[];
    fieldMapping?: FollowedWorkFieldMapping | undefined;
  }[] = [];
  snapshot: TrackerSnapshot = JiraReconciling.snapshot();
  failure: Error | null = null;

  async read(props: {
    site: string;
    email: string;
    token: string;
    followedKeys: readonly string[];
    fieldMapping?: FollowedWorkFieldMapping | undefined;
  }): Promise<TrackerSnapshot> {
    this.reads.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.snapshot;
  }
}

/** A reconcile over in-memory records and a fake followed-work tracker, with Ada's Acme Jira site `jiraSiteId` following the idea IDEA-1 and the epic DL-12. */
export class JiraReconciling {
  readonly tracker = new FakeFollowedWorkTracker();
  readonly records = new InMemoryObjectiveRecords();
  readonly pauses = new InMemoryRateLimitPauses();
  readonly fieldMappings = new InMemoryFieldMappings({
    records: this.records,
    follows: new InMemoryGithubProjectFollowRepository(),
  });
  readonly trackerMappings = new InMemoryTrackerMappings();
  readonly reconcile: TrackedObjectiveReconcile;

  constructor(props: { credentialsOpen?: boolean } = {}) {
    const resolver = new StoredFieldMappingResolver({
      fieldMappings: this.fieldMappings,
    });
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: [
        {
          provider: 'jira',
          tracker: new JiraConnectionTracker({
            tracker: this.tracker,
            vault: {
              open: async () =>
                props.credentialsOpen === false ? null : jiraCredentials,
            },
            follows: { keysOf: async () => ['IDEA-1', 'DL-12'] },
            fieldMappings: resolver,
          }),
        },
      ],
      reader: this.records,
      writer: this.records,
      pauses: this.pauses,
      ticketPriorities: new StoredTicketPriorityMapping({
        fieldMappings: this.fieldMappings,
        resolver,
      }),
      stages: new TrackedMappingApplier({
        mappings: this.trackerMappings,
        rows: new InMemoryTrackerMappedRowRepository(),
      }),
    });
    this.records.add(
      ObjectivesFixtures.target({
        connectionId: jiraSiteId,
        provider: 'jira',
        installationId: null,
        account: { login: 'Ada Example', kind: 'user' },
        connectedBy: adaId,
      }),
    );
  }

  async sync() {
    return this.reconcile.syncConnection({ connectionId: jiraSiteId });
  }

  stored() {
    return this.records.syncs.get(jiraSiteId);
  }

  /** The idea IDEA-1 with its epic DL-11 and two tickets, and the followed epic DL-12 that no idea links to. DL-99 was followed and is gone. */
  static snapshot(): TrackerSnapshot {
    const { initiative, epic, ticket } = ObjectivesFixtures;
    const jira = { provider: 'jira' };
    return {
      initiatives: [
        {
          ...initiative({ externalId: '10001', title: 'Faster onboarding' }),
          ...jira,
          url: 'https://acme.atlassian.net/browse/IDEA-1',
        },
      ],
      epics: [
        {
          ...epic({
            externalId: '10011',
            title: 'Guided setup',
            initiativeIds: ['10001'],
          }),
          ...jira,
          url: 'https://acme.atlassian.net/browse/DL-11',
        },
        {
          ...epic({
            externalId: '10012',
            title: 'Standalone epic',
            initiativeIds: [],
          }),
          ...jira,
          url: 'https://acme.atlassian.net/browse/DL-12',
        },
      ],
      tickets: [
        {
          ...ticket({ externalId: '10020', epicId: '10011', position: 0 }),
          ...jira,
          url: 'https://acme.atlassian.net/browse/DL-20',
        },
        {
          ...ticket({ externalId: '10021', epicId: '10012', position: 0 }),
          ...jira,
          url: 'https://acme.atlassian.net/browse/DL-21',
        },
      ],
      activity: [],
      truncated: false,
      droppedKeys: ['DL-99'],
    };
  }
}
