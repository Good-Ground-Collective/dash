import {
  BriefingFixtures,
  longTitle,
} from '#src/briefing/__tests__/support/briefing-fixtures.ts';
import {
  BriefingWorld,
  briefedPersonId,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import type { BriefingDraft } from '#src/briefing/contracts/briefing-draft.ts';
import type {
  BriefingChangeDraft,
  BriefingObjectiveDraft,
  BriefingSnapshotDigest,
} from '#src/briefing/contracts/briefing-snapshot.ts';
import { briefingLimits } from '#src/briefing/definitions/briefing-limits/briefing-limits.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export class Briefed {
  static async with(props: {
    tracker: { initiatives: number; epics: number };
    activity?: {
      reviewRequests?: number;
      quietPullRequests?: number;
      problemPullRequests?: number;
      failedRuns?: number;
      issues?: number;
    };
    agents?: number;
    benches?: number;
  }): Promise<BriefingSnapshotDigest> {
    const world = new BriefingWorld();
    await world.storeObjectives(
      BriefingFixtures.tracker({ ...props.tracker, title: longTitle }),
    );
    await world.storeGithub(
      BriefingFixtures.activity({
        reviewRequests: 0,
        quietPullRequests: 0,
        problemPullRequests: 0,
        failedRuns: 0,
        issues: 0,
        ...props.activity,
        title: longTitle,
      }),
    );
    for (let index = 0; index < (props.agents ?? 0); index += 1) {
      const id = `30000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      await world.addAgentAccount({ id, agentName: `agent-${index}` });
      world.sessions.add(
        StoredAgentSessions.state({
          reportedBy: id,
          sessionId: `session-${index}`,
          reporterName: `agent-${index}`,
          summary: longTitle,
          updatedAt: `2026-11-26T11:${String(index).padStart(2, '0')}:00.000Z`,
        }),
      );
    }
    for (let index = 0; index < (props.benches ?? 0); index += 1) {
      const id = `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      await world.addBench({ id, benchId: `bench-${index}` });
      world.sessions.add(
        StoredAgentSessions.state({
          reportedBy: id,
          sessionId: `bench-session-${index}`,
          benchId: `bench-${index}`,
          summary: longTitle,
          updatedAt: `2026-11-26T11:${String(index).padStart(2, '0')}:00.000Z`,
        }),
      );
    }
    return world.snapshot().of({
      userId: briefedPersonId,
      workspaceId: foundingWorkspaceId,
      now: fixedNow,
      previousBriefingAt: null,
    });
  }

  /** The digest's sections back as a draft whose changes since the last briefing are titled `change-1`, `change-2` and so on. */
  static drafted(props: {
    digest: BriefingSnapshotDigest;
    changes: number;
  }): BriefingDraft {
    const { digest } = props;
    const unreffed = <Item extends { ref: string }>(items: Item[]) =>
      items.map(({ ref: _ref, ...item }) => item);
    const objective = ({
      ref: _ref,
      initiativeRef: _initiativeRef,
      ...rest
    }: BriefingSnapshotDigest['objectives'][number]): BriefingObjectiveDraft =>
      rest;
    const change = (index: number): BriefingChangeDraft => ({
      kind: 'epic',
      provider: 'github',
      change: 'progressed',
      title: `change-${index}`.padEnd(briefingLimits.titleLength, 'x'),
      url: 'https://github.com/acme/web/issues/12',
      initiativeTitle: null,
      status: 'active',
      progress: { source: 'tracker', done: 1, review: 0, doing: 0, total: 4 },
      ticketsClosed: 1,
      pullRequestsMerged: 0,
    });
    return {
      sinceLastBriefing: {
        ...digest.sinceLastBriefing,
        changes: Array.from({ length: props.changes }, (_, index) =>
          change(index + 1),
        ),
      },
      initiatives: digest.objectives
        .filter(({ kind }) => kind === 'initiative')
        .map((initiative) => ({
          initiative: objective(initiative),
          epics: digest.objectives
            .filter(({ initiativeRef }) => initiativeRef === initiative.ref)
            .map(objective),
        })),
      reviewRequests: unreffed(digest.github.reviewRequests),
      myPullRequests: unreffed(digest.github.myPullRequests),
      failedRuns: unreffed(digest.github.failedRuns),
      assignedIssues: unreffed(digest.github.assignedIssues),
      agents: unreffed(digest.agents),
      benches: unreffed(digest.benches),
      connections: unreffed(digest.connections),
    };
  }

  static size(digest: BriefingSnapshotDigest): number {
    return JSON.stringify(digest).length;
  }
}
