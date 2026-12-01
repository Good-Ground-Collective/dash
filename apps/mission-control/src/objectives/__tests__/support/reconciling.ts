import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryGithubProjectFollowRepository } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  FakeTaskTracker,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { RecordingObjectiveAttention } from '#src/objectives/__tests__/support/recording-objective-attention.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';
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

/** A reconcile over in-memory records and a fake tracker, with Acme's organisation connection `ownedId` to read unless a target is given. */
export class Reconciling {
  readonly tracker = new FakeTaskTracker();
  readonly records = new InMemoryObjectiveRecords();
  readonly attention = new RecordingObjectiveAttention();
  readonly tokens: HeldProjectsTokens;
  readonly follows = new InMemoryGithubProjectFollowRepository();
  readonly pauses = new InMemoryRateLimitPauses();
  readonly reconcile: TrackedObjectiveReconcile;

  constructor(
    props: {
      target?: ObjectiveSyncTarget;
      tokens?: ReadonlyMap<string, string>;
    } = {},
  ) {
    this.tokens = new HeldProjectsTokens(props.tokens ?? new Map());
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: [
        {
          provider: 'github',
          tracker: new GithubConnectionTracker({
            tracker: this.tracker,
            projectsTokens: this.tokens,
            projectFollows: this.follows,
          }),
        },
      ],
      reader: this.records,
      writer: this.records,
      attention: this.attention,
      pauses: this.pauses,
    });
    this.records.add(props.target ?? ObjectivesFixtures.target());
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
