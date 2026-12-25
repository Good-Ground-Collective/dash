import { z } from 'zod';

import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BriefingDraft } from '#src/briefing/contracts/briefing-draft.ts';
import {
  type BriefingConnectionDraft,
  type BriefingCounts,
  type BriefingSnapshotDigest,
  briefingSnapshotSchema,
} from '#src/briefing/contracts/briefing-snapshot.ts';
import { briefingLimits } from '#src/briefing/definitions/briefing-limits/briefing-limits.ts';
import { BriefingAgentSections } from '#src/briefing/services/briefing-agent-sections/briefing-agent-sections.ts';
import { BriefingChangeSections } from '#src/briefing/services/briefing-change-sections/briefing-change-sections.ts';
import { BriefingFit } from '#src/briefing/services/briefing-fit/briefing-fit.ts';
import { BriefingGithubSections } from '#src/briefing/services/briefing-github-sections/briefing-github-sections.ts';
import { BriefingObjectiveSections } from '#src/briefing/services/briefing-objective-sections/briefing-objective-sections.ts';
import { BriefingText } from '#src/briefing/services/briefing-text/briefing-text.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import type {
  ConnectionRecords,
  GithubRecordReader,
} from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';
import { DistinctObjectives } from '#src/objectives/definitions/distinct-objectives/distinct-objectives.ts';
import type { Overlay } from '#src/objectives/contracts/objectives.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type {
  ConnectionObjectives,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const sourcedBriefingSnapshotPropsSchema = z.object({
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  overlays: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
  github: z.custom<Pick<GithubRecordReader, 'recordsFor'>>(),
  sessions: z.custom<Pick<AgentSessionRepository, 'listUpdatedSince'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'listForPerson'>>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
});

export interface BriefingSnapshot {
  /** One person's objectives, GitHub work, agents, benches and connection health as Dash stored them at `now`, trimmed to fixed caps and a character budget. Holds what changed since `previousBriefingAt`, or in the last 24 hours when the person has no earlier briefing. Reads nothing from a provider. */
  of(props: {
    userId: string;
    now: Date;
    previousBriefingAt: Date | null;
  }): Promise<BriefingSnapshotDigest>;
}

/** What the snapshot reads of one stored connection. */
interface ConnectionRead {
  accountLogin: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

/** A connection's objectives with the overlays of its workspace, which only they may use. */
type OverlaidObjectives = ConnectionObjectives & {
  overlays: ReadonlyMap<string, Overlay>;
};

/**
 * The snapshot the briefing writer reads, built from the same readers and assemblies the
 * objectives, GitHub feed and agent sessions endpoints use, so it holds nothing they don't.
 * Objectives and GitHub work are those of the connections of every workspace the person belongs to:
 * an objective several of them hold appears once, with the overlay of the workspace whose copy
 * was kept, and only the GitHub work of the login they have linked counts as theirs, with that of
 * a token's login on a guest connection they added. Agents and benches are those of the service
 * accounts in those workspaces, with the sessions those accounts reported in the last 24 hours.
 * `counts` report each source before trimming.
 */
export class SourcedBriefingSnapshot implements BriefingSnapshot {
  private readonly objectives: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlays: Pick<ObjectiveOverlayRepository, 'listFor'>;
  private readonly github: Pick<GithubRecordReader, 'recordsFor'>;
  private readonly sessions: Pick<AgentSessionRepository, 'listUpdatedSince'>;
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly workspaces: Pick<WorkspaceRepository, 'listForPerson'>;
  private readonly logins: LinkedLogins;

  constructor(props: z.input<typeof sourcedBriefingSnapshotPropsSchema>) {
    const parsed = sourcedBriefingSnapshotPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.overlays = parsed.overlays;
    this.github = parsed.github;
    this.sessions = parsed.sessions;
    this.principals = parsed.principals;
    this.workspaces = parsed.workspaces;
    this.logins = new LinkedLogins(parsed);
  }

  async of(props: {
    userId: string;
    now: Date;
    previousBriefingAt: Date | null;
  }): Promise<BriefingSnapshotDigest> {
    const { userId, now, previousBriefingAt } = props;
    const workspaces = await this.workspaces.listForPerson({ userId });
    const workspaceIds = workspaces.map(({ id }) => id);
    const [objectiveRecords, githubRecords, principals, readerLogin] =
      await Promise.all([
        this.objectivesOf(workspaceIds),
        this.githubRecordsOf(workspaceIds),
        this.principalsOf(workspaceIds),
        this.logins.githubLoginOf({ userId }),
      ]);
    const states = await this.sessionStatesOf({ principals, now });

    const objectives = ObjectivesAssembly.assemble({
      connections: objectiveRecords,
      overlays: new Map(),
      statuses: ['active'],
      now,
    });
    const feed = GithubFeedAssembly.assemble(githubRecords, {
      readerUserId: userId,
      readerLogin,
    });
    const sessions = BriefingAgentSections.sessionsOf({ states, principals });

    const draft: BriefingDraft = {
      sinceLastBriefing: SourcedBriefingSnapshot.changesSince({
        connections: objectiveRecords,
        now,
        previousBriefingAt,
      }),
      initiatives: BriefingObjectiveSections.initiatives(objectives),
      ...BriefingGithubSections.sections(feed),
      agents: BriefingAgentSections.agents(sessions),
      benches: BriefingAgentSections.benches({ principals, sessions }),
      connections: SourcedBriefingSnapshot.connections({
        now,
        objectives: objectives.connections,
        feed: feed.connections,
      }),
    };
    const counts: BriefingCounts = {
      objectives: BriefingObjectiveSections.total(objectives),
      ...BriefingGithubSections.counts(feed),
      agents: sessions.length,
      benches: BriefingAgentSections.benchCount(principals),
    };

    return briefingSnapshotSchema.parse(
      BriefingFit.digest({ draft, takenAt: now.toISOString(), counts }),
    );
  }

  /** Connections whose last read worked go first, so another workspace's stale copy of an epic never hides a fresh one. */
  private async objectivesOf(
    workspaceIds: readonly string[],
  ): Promise<OverlaidObjectives[]> {
    const read = await Promise.all(
      workspaceIds.map(async (workspaceId) => {
        const [connections, overlays] = await Promise.all([
          this.objectives.recordsFor({ workspaceId }),
          this.overlays.listFor({ workspaceId }),
        ]);
        return connections.map((connection) => ({ ...connection, overlays }));
      }),
    );
    return DistinctObjectives.of(
      read
        .flat()
        .toSorted(
          (left, right) =>
            Number(left.lastError !== null) - Number(right.lastError !== null),
        ),
    );
  }

  private async githubRecordsOf(
    workspaceIds: readonly string[],
  ): Promise<ConnectionRecords[]> {
    const records = await Promise.all(
      workspaceIds.map((workspaceId) =>
        this.github.recordsFor({ workspaceId }),
      ),
    );
    return records.flat();
  }

  private async principalsOf(
    workspaceIds: readonly string[],
  ): Promise<ServicePrincipal[]> {
    const principals = await Promise.all(
      workspaceIds.map((workspaceId) =>
        this.principals.listInWorkspace({ workspaceId }),
      ),
    );
    return principals.flat();
  }

  /** Session state in each workspace that has a service account. */
  private async sessionStatesOf(props: {
    principals: readonly ServicePrincipal[];
    now: Date;
  }): Promise<AgentSessionState[]> {
    const since = new Date(
      props.now.getTime() - briefingLimits.agentWindowMilliseconds,
    );
    const workspaceIds = new Set(
      props.principals.map((principal) => principal.workspaceId),
    );

    const states = await Promise.all(
      [...workspaceIds].map((workspaceId) =>
        this.sessions.listUpdatedSince({ since, workspaceId }),
      ),
    );
    return states.flat();
  }

  private static changesSince(props: {
    connections: readonly OverlaidObjectives[];
    now: Date;
    previousBriefingAt: Date | null;
  }): BriefingDraft['sinceLastBriefing'] {
    const { now, previousBriefingAt } = props;
    return BriefingChangeSections.since({
      connections: props.connections,
      objectives: ObjectivesAssembly.assemble({
        connections: props.connections,
        overlays: new Map(),
        statuses: ['active', 'parked', 'done'],
        now,
      }),
      since:
        previousBriefingAt ??
        new Date(now.getTime() - briefingLimits.fallbackWindowMilliseconds),
      previousBriefingAt,
    });
  }

  private static connections(props: {
    now: Date;
    objectives: readonly (ConnectionRead & { provider: string })[];
    feed: readonly ConnectionRead[];
  }): BriefingConnectionDraft[] {
    const { now } = props;
    return [
      ...props.objectives.map((connection) => ({
        source: 'objectives' as const,
        ...connection,
      })),
      ...props.feed.map((connection) => ({
        source: 'github' as const,
        provider: 'github',
        ...connection,
      })),
    ]
      .slice(0, briefingLimits.connections)
      .map((connection) => ({
        source: connection.source,
        provider: connection.provider,
        accountLogin: BriefingText.cap(
          connection.accountLogin,
          briefingLimits.nameLength,
        ),
        lastSyncedAt: connection.lastSyncedAt,
        stale:
          connection.lastSyncedAt === null ||
          now.getTime() - new Date(connection.lastSyncedAt).getTime() >
            briefingLimits.staleConnectionMilliseconds,
        lastError: BriefingText.capped(
          connection.lastError,
          briefingLimits.textLength,
        ),
      }));
  }
}
