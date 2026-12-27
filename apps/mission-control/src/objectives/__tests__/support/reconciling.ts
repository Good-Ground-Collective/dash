import type { FollowableProject } from '@dash/integrations-core';

import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import {
  InMemoryGithubProjectFollowRepository,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import { InMemoryFieldMappings } from '#src/objectives/__tests__/support/field-mappings/in-memory-field-mappings.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  FakeTaskTracker,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { StoredTicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { InMemoryTrackerMappedRowRepository } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapped-row-repository.ts';
import { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import { TrackedObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

class HeldProjectsTokens {
  readonly opened: string[] = [];

  private readonly tokens: ReadonlyMap<string, string>;

  constructor(tokens: ReadonlyMap<string, string>) {
    this.tokens = tokens;
  }

  async open(props: { connectionId: string }): Promise<string | null> {
    this.opened.push(props.connectionId);
    return this.tokens.get(props.connectionId) ?? null;
  }
}

/** A reconcile over in-memory records and a fake tracker, with Acme's organisation connection `ownedId` to read unless a target is given. The connection follows the Launch Project unless `follows` says otherwise. */
export class Reconciling {
  readonly tracker = new FakeTaskTracker();
  readonly records = new InMemoryObjectiveRecords();
  readonly tokens: HeldProjectsTokens;
  readonly follows = new InMemoryGithubProjectFollowRepository();
  readonly pauses = new InMemoryRateLimitPauses();
  readonly fieldMappings = new InMemoryFieldMappings({
    records: this.records,
    follows: this.follows,
  });
  readonly trackerMappings = new InMemoryTrackerMappings();
  readonly reconcile: TrackedObjectiveReconcile;

  constructor(
    props: {
      target?: ObjectiveSyncTarget;
      tokens?: ReadonlyMap<string, string>;
      follows?: FollowableProject[];
    } = {},
  ) {
    this.tokens = new HeldProjectsTokens(props.tokens ?? new Map());
    const resolver = new StoredFieldMappingResolver({
      fieldMappings: this.fieldMappings,
    });
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: [
        {
          provider: 'github',
          tracker: new GithubConnectionTracker({
            tracker: this.tracker,
            projectsTokens: this.tokens,
            projectFollows: this.follows,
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
    const target = props.target ?? ObjectivesFixtures.target();
    this.follows.rows.set(target.connectionId, [
      ...(props.follows ?? [launchProject]),
    ]);
    this.records.add(target);
  }

  async sync() {
    return this.reconcile.syncConnection({ connectionId: ownedId });
  }

  stored() {
    return this.records.syncs.get(ownedId);
  }

  /** Ada's personal account, which holds `token` when one is given. */
  static personal(token?: string): Reconciling {
    return new Reconciling({
      target: ObjectivesFixtures.target({
        account: { login: 'ada', kind: 'user' },
      }),
      tokens: token === undefined ? new Map() : new Map([[ownedId, token]]),
    });
  }
}
