import { z } from 'zod';

import { InMemoryViewerTimeZones } from '#src/objectives/__tests__/support/attention/in-memory-viewer-time-zones.ts';
import { InMemoryArtifactComments } from '#src/artifacts/__tests__/support/in-memory-artifact-comments.ts';
import { InMemoryArtifactRenders } from '#src/artifacts/__tests__/support/in-memory-artifact-renders.ts';
import { InMemoryArtifactTickets } from '#src/artifacts/__tests__/support/tickets/in-memory-artifact-tickets.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type {
  Identity,
  PrincipalSession,
} from '#src/auth/services/identity/identity.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import {
  adaId,
  agentId,
  FakeTaskTracker,
  fixedNow,
  graceId,
  linusId,
  ObjectivesFixtures,
  ownedId,
  thumbnailOrigin,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  InMemoryObjectiveOverlays,
  InMemoryObjectiveRecords,
} from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { InMemoryFieldMappings } from '#src/objectives/__tests__/support/field-mappings/in-memory-field-mappings.ts';
import { InMemoryTrackerMappedRowRepository } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapped-row-repository.ts';
import { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import { InMemoryTrackerMappingChanges } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mapping-changes.ts';
import { InMemoryTrackerScopeCatalog } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-scope-catalog.ts';
import { InMemoryObjectivesSettings } from '#src/objectives/__tests__/support/in-memory-objectives-settings.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import {
  InMemoryGithubProjectFollowRepository,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryJiraSiteWebhookRepository } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { GithubConnectionTracker } from '#src/objectives/services/connection-tracker/github-connection-tracker.ts';
import {
  type FieldMappingFields,
  TrackedFieldMappingFields,
} from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/** The workspace each person's session is in. */
const homeWorkspaces = new Map([
  [adaId, foundingWorkspaceId],
  [linusId, foundingWorkspaceId],
  [graceId, otherWorkspaceId],
]);

const objectivesHarnessPropsSchema = z.object({
  fieldMapping: z.custom<FieldMappingFields>().optional(),
});

/**
 * The objectives module over in-memory rows and overlays and a fake provider tracker, with
 * Ada's owned acme connection added. A `session=<user id>` cookie signs that person in,
 * acting in their own workspace: Ada and Linus, who connected nothing, share the founding one,
 * and Grace is in another. Linus is a plain member; Ada and Grace own theirs.
 */
export class ObjectivesHarness {
  readonly tracker = new FakeTaskTracker();
  readonly records = new InMemoryObjectiveRecords().add(
    ObjectivesFixtures.target(),
  );
  readonly follows = new InMemoryGithubProjectFollowRepository();
  readonly overlays = new InMemoryObjectiveOverlays();
  readonly orphans = new InMemoryObjectiveOrphans({ overlays: this.overlays });
  readonly fieldMappings = new InMemoryFieldMappings({
    records: this.records,
    follows: this.follows,
  });
  readonly trackerMappings = new InMemoryTrackerMappings();
  readonly mappedRows = new InMemoryTrackerMappedRowRepository();
  readonly mappingChanges = new InMemoryTrackerMappingChanges({
    mappings: this.trackerMappings,
  });
  readonly scopeCatalog = new InMemoryTrackerScopeCatalog();
  readonly liveEvents = new InProcessLiveEvents();
  readonly timeZones = new InMemoryViewerTimeZones();
  readonly artifacts = new InMemoryArtifacts();
  readonly artifactTickets = new InMemoryArtifactTickets({
    artifacts: this.artifacts,
  });
  readonly renders = new InMemoryArtifactRenders({ artifacts: this.artifacts });
  readonly artifactComments = new InMemoryArtifactComments({
    artifacts: this.artifacts,
    authors: { [adaId]: 'Ada' },
  });
  readonly agentQuestions = new InMemoryAgentQuestions();
  readonly module: ObjectivesModule;
  private app: ZodFastifyInstance | undefined;
  private readonly sessionWorkspaces = new Map(homeWorkspaces);
  private readonly members: MemoryMemberRow[] = [...homeWorkspaces].map(
    ([userId, workspaceId]) => ({
      workspaceId,
      userId,
      role: userId === linusId ? 'member' : 'owner',
      lastUsedAt: null,
      createdAt: fixedNow,
    }),
  );

  constructor(props: z.input<typeof objectivesHarnessPropsSchema> = {}) {
    const { fieldMapping } = objectivesHarnessPropsSchema.parse(props);
    const reporter = {
      principalId: agentId,
      workspaceId: homeWorkspaces.get(adaId) ?? '',
      name: 'Juniper',
    };
    this.follows.rows.set(ownedId, [launchProject]);
    this.artifactTickets.knowReporter(reporter);
    this.agentQuestions.knowReporter(reporter);
    this.module = new ObjectivesModule({
      fieldMapping:
        fieldMapping ?? new TrackedFieldMappingFields({ sources: [] }),
      artifacts: this.artifactTickets,
      artifactComments: this.artifactComments,
      agentQuestions: this.agentQuestions,
      thumbnailOrigin,
      tracking: new ObjectiveTracking({
        trackers: [
          {
            provider: 'github',
            tracker: new GithubConnectionTracker({
              tracker: this.tracker,
              projectsTokens: null,
              projectFollows: this.follows,
              fieldMappings: { githubFieldsOf: async () => ({}) },
            }),
          },
        ],
        pauses: new InMemoryRateLimitPauses(),
      }),
      ...this.signedIn(),
      reader: this.records,
      writer: this.records,
      syncStates: this.records,
      dependencies: this.records,
      jiraSiteWebhooks: new InMemoryJiraSiteWebhookRepository(),
      timeZones: this.timeZones,
      overlays: this.overlays,
      orphans: this.orphans,
      settings: new InMemoryObjectivesSettings(),
      fieldMappingRepository: this.fieldMappings,
      trackerMappings: this.trackerMappings,
      mappedRows: this.mappedRows,
      mappingStores: {
        changes: this.mappingChanges,
        catalog: this.scopeCatalog,
      },
      liveEvents: this.liveEvents,
    });
  }

  /** Adds the person to the founding workspace as a member, with their session in it. */
  join(props: { userId: string }): void {
    this.sessionWorkspaces.set(props.userId, foundingWorkspaceId);
    this.members.push({
      workspaceId: foundingWorkspaceId,
      userId: props.userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: fixedNow,
    });
  }

  /** Takes the person out of their workspace, leaving their session in it. */
  leave(props: { userId: string }): void {
    const at = this.members.findIndex(({ userId }) => userId === props.userId);
    if (at >= 0) {
      this.members.splice(at, 1);
    }
  }

  async sync(): Promise<this> {
    await this.module.reconcile.syncConnection({ connectionId: ownedId });
    return this;
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN), this.module],
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  /** Signs in whoever the cookie names, and decides what they may do by their role. */
  private signedIn() {
    const workspaces = new InMemoryWorkspaces({ members: this.members });
    const identity: Pick<Identity, 'session'> = {
      session: async ({ headers }): Promise<PrincipalSession | null> => {
        const userId = /session=(?<id>[\w-]+)/u.exec(
          headers.get('cookie') ?? '',
        )?.groups?.['id'];
        return userId === undefined
          ? null
          : {
              principalId: userId,
              kind: 'user',
              expiresAt: fixedNow,
              workspaceId: this.sessionWorkspaces.get(userId) ?? null,
            };
      },
    };
    const authorization = new RoleBasedWorkspaceAuthorization({
      identity,
      workspaces,
    });
    return { identity, workspaces, authorization };
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }
}
