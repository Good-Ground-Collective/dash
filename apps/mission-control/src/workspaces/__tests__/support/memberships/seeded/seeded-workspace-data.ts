import { z } from 'zod';

import { SeededAgentData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-agent-data.ts';
import { SeededConnectionData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-connection-data.ts';
import { SeededGithubData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-github-data.ts';
import { SeededMissionData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-mission-data.ts';
import { SeededObjectiveData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-objective-data.ts';
import { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

const seededWorkspaceDataPropsSchema = z.object({
  tag: z.enum(['a', 'b']),
  ownerId: z.uuid(),
  memberId: z.uuid(),
});

/**
 * One workspace holding a row in every workspace table it can, written past the repositories so a
 * row is there whatever wrote it in the product. The same two people own and belong to it.
 */
export class SeededWorkspaceData {
  readonly workspaceId: string;
  private readonly rows: SeededRows;

  constructor(props: z.input<typeof seededWorkspaceDataPropsSchema>) {
    this.rows = new SeededRows(seededWorkspaceDataPropsSchema.parse(props));
    this.workspaceId = this.rows.workspaceId;
  }

  /** The statements that write the workspace, to run in order. */
  statements(): string[] {
    return [
      ...SeededWorkspaceData.membership(this.rows),
      ...SeededWorkspaceData.accounts(this.rows),
      ...SeededWorkspaceData.spend(this.rows),
      ...SeededConnectionData.statements(this.rows),
      ...SeededGithubData.statements(this.rows),
      ...SeededObjectiveData.statements(this.rows),
      ...SeededAgentData.statements(this.rows),
      ...SeededMissionData.statements(this.rows),
    ];
  }

  private static membership(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId, tag } = rows;
    const then = '2026-01-01T00:00:00Z';
    return [
      rows.insert('workspace', { id: workspaceId, name: `Seeded ${tag}` }),
      rows.insert('workspace_member', {
        workspaceId: workspaceId,
        userId: ownerId,
        role: 'owner',
      }),
      rows.insert('workspace_member', {
        workspaceId: workspaceId,
        userId: memberId,
        role: 'member',
      }),
      rows.insert('workspace_setting', {
        workspaceId: workspaceId,
        timeZone: 'Europe/London',
      }),
      rows.insert('workspace_invite', {
        workspaceId: workspaceId,
        role: 'member',
        tokenHash: `invite-${tag}`,
        createdBy: ownerId,
        expiresAt: then,
      }),
      rows.insert('session', {
        userId: memberId,
        token: `session-${tag}`,
        expiresAt: then,
        activeWorkspaceId: workspaceId,
      }),
      rows.insert('device_token', {
        userId: memberId,
        tokenHash: `device-${tag}`,
        tokenStart: 'dash_device_x',
        name: 'Phone',
        platform: 'ios',
        activeWorkspaceId: workspaceId,
      }),
    ];
  }

  /** One row of each kind of metered spend. */
  private static spend(rows: SeededRows): string[] {
    const { workspaceId, memberId, tag } = rows;
    const then = '2026-01-01T00:00:00Z';
    return [
      rows.insert('agent_summary_spend', {
        workspaceId: workspaceId,
        userId: memberId,
        status: 'written',
        spentAt: then,
      }),
      rows.insert('mention_spend', {
        workspaceId: workspaceId,
        userId: memberId,
        status: 'classified',
        spentAt: then,
      }),
      rows.insert('review_pick_spend', {
        workspaceId: workspaceId,
        userId: memberId,
        pullRequestNodeId: `PR_${tag}`,
        headSha: 'abc123',
        spentAt: then,
      }),
    ];
  }

  /** A bench and an agent, with their keys. */
  private static accounts(rows: SeededRows): string[] {
    const { workspaceId, ownerId, memberId, tag } = rows;
    return [rows.id(10), rows.id(11)].flatMap((principalId, index) => [
      rows.insert('user', {
        id: principalId,
        name: `Service ${tag}${index}`,
        email: `service-${tag}${index}@example.com`,
        kind: 'service',
      }),
      rows.insert('service_profile', {
        principalId: principalId,
        ownerUserId: index === 0 ? ownerId : memberId,
        workspaceId: workspaceId,
        description: 'Seeded',
        ...(index === 0 ? { benchId: 'studio' } : { agentName: 'reviewer' }),
      }),
      rows.insert('apikey', {
        referenceId: principalId,
        key: `key-${tag}${index}`,
      }),
    ]);
  }
}
