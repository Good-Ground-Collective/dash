import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import {
  FakeTaskTracker,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  InMemoryObjectiveOverlays,
  InMemoryObjectiveRecords,
} from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { InMemoryStatusStages } from '#src/objectives/__tests__/support/status-stages/in-memory-status-stages.ts';
import { InMemoryObjectivesSettings } from '#src/objectives/__tests__/support/in-memory-objectives-settings.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { RecordingObjectiveAttention } from '#src/objectives/__tests__/support/recording-objective-attention.ts';
import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

/**
 * The objectives module over in-memory rows and overlays and a fake provider tracker, with
 * Ada's owned acme connection added. A `session=<user id>` cookie signs that person in.
 */
export class ObjectivesHarness {
  readonly tracker = new FakeTaskTracker();
  readonly records = new InMemoryObjectiveRecords().add(
    ObjectivesFixtures.target(),
  );
  readonly overlays = new InMemoryObjectiveOverlays();
  readonly orphans = new InMemoryObjectiveOrphans({ overlays: this.overlays });
  readonly attention = new RecordingObjectiveAttention();
  readonly statusStages = new InMemoryStatusStages({ records: this.records });
  readonly liveEvents = new InProcessLiveEvents();
  readonly module: ObjectivesModule;
  private app: ZodFastifyInstance | undefined;

  constructor() {
    this.module = new ObjectivesModule({
      tracking: new ObjectiveTracking({
        trackers: [
          {
            provider: 'github',
            tracker: new GithubConnectionTracker({
              tracker: this.tracker,
              projectsTokens: null,
              projectFollows: null,
            }),
          },
        ],
        pauses: new InMemoryRateLimitPauses(),
      }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : { principalId: userId, kind: 'user', expiresAt: fixedNow };
        },
      },
      reader: this.records,
      writer: this.records,
      overlays: this.overlays,
      orphans: this.orphans,
      settings: new InMemoryObjectivesSettings(),
      statusStages: this.statusStages,
      attention: this.attention,
      liveEvents: this.liveEvents,
    });
  }

  async sync(): Promise<this> {
    await this.module.reconcile.syncConnection({ connectionId: ownedId });
    return this;
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [this.module],
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }
}
