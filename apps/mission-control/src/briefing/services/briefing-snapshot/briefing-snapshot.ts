import { z } from 'zod';

import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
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
import type { BriefingOwner } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import {
  ObjectivesAssembly,
  type OverlaidConnection,
} from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';

const sourcedBriefingSnapshotPropsSchema = z.object({
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  overlays: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
  github: z.custom<Pick<GithubRecordReader, 'recordsFor'>>(),
  sessions: z.custom<Pick<AgentSessionRepository, 'listUpdatedSince'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
});

export interface BriefingSnapshot {
  /** The workspace's objectives, GitHub work, agents, benches and connection health as Dash stored them at `now`, for one of its members, trimmed to fixed caps and a character budget. Holds what changed since `previousBriefingAt`, or in the last 24 hours when the person has no earlier briefing there. Reads nothing from a provider. */
  of(
    props: BriefingOwner & { now: Date; previousBriefingAt: Date | null },
  ): Promise<BriefingSnapshotDigest>;
}

/** What the snapshot reads of one stored connection. */
interface ConnectionRead {
  accountLogin: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

/**
 * The snapshot the briefing writer reads, built from the same readers and assemblies the
 * objectives, GitHub feed and agent sessions endpoints use, so it holds nothing they don't.
 * Objectives and GitHub work are those of the workspace's connections, with its overlays, and only
 * the GitHub work of the login the person has linked counts as theirs, with that of a token's login
 * on a guest connection they added. Agents and benches are those of the workspace's service
 * accounts, with the sessions those accounts reported there in the last 24 hours.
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
  private readonly logins: LinkedLogins;

  constructor(props: z.input<typeof sourcedBriefingSnapshotPropsSchema>) {
    const parsed = sourcedBriefingSnapshotPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.overlays = parsed.overlays;
    this.github = parsed.github;
    this.sessions = parsed.sessions;
    this.principals = parsed.principals;
    this.logins = new LinkedLogins(parsed);
  }

  async of(
    props: BriefingOwner & { now: Date; previousBriefingAt: Date | null },
  ): Promise<BriefingSnapshotDigest> {
    const { userId, now, previousBriefingAt } = props;
    const { objectiveRecords, githubRecords, principals, states, readerLogin } =
      await this.stored(props);

    const objectives = ObjectivesAssembly.assemble({
      connections: objectiveRecords,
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

  /** Everything Dash stored for the workspace that the snapshot is built from, and the login the person has linked. */
  private async stored(props: BriefingOwner & { now: Date }) {
    const { userId, workspaceId, now } = props;
    const since = new Date(
      now.getTime() - briefingLimits.agentWindowMilliseconds,
    );
    const [connections, overlays, githubRecords, principals, states, login] =
      await Promise.all([
        this.objectives.recordsFor({ workspaceId }),
        this.overlays.listFor({ workspaceId }),
        this.github.recordsFor({ workspaceId }),
        this.principals.listInWorkspace({ workspaceId }),
        this.sessions.listUpdatedSince({ since, workspaceId }),
        this.logins.githubLoginOf({ userId }),
      ]);

    return {
      objectiveRecords: ObjectivesAssembly.overlaid({ connections, overlays }),
      githubRecords,
      principals,
      states,
      readerLogin: login,
    };
  }

  private static changesSince(props: {
    connections: readonly OverlaidConnection[];
    now: Date;
    previousBriefingAt: Date | null;
  }): BriefingDraft['sinceLastBriefing'] {
    const { now, previousBriefingAt } = props;
    return BriefingChangeSections.since({
      connections: props.connections,
      objectives: ObjectivesAssembly.assemble({
        connections: props.connections,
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
