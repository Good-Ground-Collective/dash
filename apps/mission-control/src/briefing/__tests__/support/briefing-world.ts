import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { Activity, TrackerSnapshot } from '@dash/integrations-core';

import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import { SourcedBriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { GithubSyncTarget } from '#src/github-feed/contracts/github-source.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import {
  InMemoryObjectiveOverlays,
  InMemoryObjectiveRecords,
} from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
  type MemoryWorkspaceRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

export const briefedPersonId = adaId;
export const otherPersonId = '00000000-0000-4000-8000-00000000000b';
export const syncedAt = new Date('2026-11-26T11:30:00.000Z');

/** Ada's stored data in memory, ready to snapshot: both of her connections read, and her service accounts and what they reported. */
export class BriefingWorld {
  readonly objectives = new InMemoryObjectiveRecords();
  readonly overlays = new InMemoryObjectiveOverlays();
  readonly github = new InMemoryGithubRecords();
  readonly sessions = new StoredAgentSessions();
  readonly principals = new InMemoryServicePrincipalRepository();
  /** Ada has linked `ada`, the login her connections are read with. */
  readonly linkedAccounts = LinkedGithubAccounts.of({
    [briefedPersonId]: 'ada',
  });
  /** Ada's memberships: the founding workspace, until `join` adds another. */
  readonly memberships = {
    workspaces: new Array<MemoryWorkspaceRow>(),
    members: new Array<MemoryMemberRow>(),
  };
  readonly workspaces = new InMemoryWorkspaces(this.memberships);
  constructor() {
    this.join(foundingWorkspaceId);
  }

  /** Adds the workspace with Ada, or `userId`, as a member of it. */
  join(workspaceId: string, userId: string = briefedPersonId): void {
    if (!this.memberships.workspaces.some(({ id }) => id === workspaceId)) {
      this.memberships.workspaces.push({
        id: workspaceId,
        name: 'A workspace',
      });
    }
    this.memberships.members.push({
      workspaceId,
      userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: new Date(),
    });
  }

  /** The snapshot of Ada, or of `userId`, at the fixtures' now with no earlier briefing. */
  digest(userId: string = briefedPersonId) {
    return this.snapshot().of({
      userId,
      now: fixedNow,
      previousBriefingAt: null,
    });
  }

  snapshot(): SourcedBriefingSnapshot {
    return new SourcedBriefingSnapshot({
      objectives: this.objectives,
      overlays: this.overlays,
      github: this.github,
      sessions: this.sessions,
      principals: this.principals,
      workspaces: this.workspaces,
      linkedAccounts: this.linkedAccounts,
    });
  }

  async storeObjectives(
    tracker: TrackerSnapshot = ObjectivesFixtures.snapshot(),
  ): Promise<this> {
    this.objectives.add(ObjectivesFixtures.target());
    await this.objectives.replace({
      connectionId: ownedId,
      records: TrackerRecords.from(tracker),
      truncated: false,
      droppedKeys: tracker.droppedKeys ?? [],
      syncedAt,
    });
    return this;
  }

  /** A read of Ada's acme connection in the founding workspace, or of the connection `target` describes. */
  async storeGithub(
    activity: Activity = GithubFeedFixtures.activity(),
    target: Partial<GithubSyncTarget> = {},
  ): Promise<this> {
    const stored = GithubFeedFixtures.target(target);
    this.github.add(stored);
    await this.github.replace({
      connectionId: stored.connectionId,
      viewerLogin: 'ada',
      records: ActivityRecords.from({
        activity,
        viewerLogin: 'ada',
      }),
      releaseReads: [],
      truncated: false,
      syncedAt,
    });
    return this;
  }

  async addBench(props: {
    id: string;
    benchId: string;
    ownerUserId?: string;
    workspaceId?: string;
  }): Promise<void> {
    await this.principals.create({
      id: props.id,
      email: `svc-${props.id}@service.invalid`,
      name: props.benchId,
      ownerUserId: props.ownerUserId ?? briefedPersonId,
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      benchId: props.benchId,
      agentName: null,
      description: `The ${props.benchId} desk`,
      hue: 'blue',
      scopes: ['heartbeat:write', 'telemetry:write'],
    });
  }

  async addAgentAccount(props: {
    id: string;
    agentName: string;
  }): Promise<void> {
    await this.principals.create({
      id: props.id,
      email: `svc-${props.id}@service.invalid`,
      name: props.agentName,
      ownerUserId: briefedPersonId,
      workspaceId: foundingWorkspaceId,
      benchId: null,
      agentName: props.agentName,
      description: 'Runs in CI',
      hue: 'green',
      scopes: ['heartbeat:write'],
    });
  }
}
