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
        workspace_id: workspaceId,
        user_id: ownerId,
        role: 'owner',
      }),
      rows.insert('workspace_member', {
        workspace_id: workspaceId,
        user_id: memberId,
        role: 'member',
      }),
      rows.insert('workspace_invite', {
        workspace_id: workspaceId,
        role: 'member',
        token_hash: `invite-${tag}`,
        created_by: ownerId,
        expires_at: then,
      }),
      rows.insert('session', {
        user_id: memberId,
        token: `session-${tag}`,
        expires_at: then,
        active_workspace_id: workspaceId,
      }),
      rows.insert('device_token', {
        user_id: memberId,
        token_hash: `device-${tag}`,
        token_start: 'dash_device_x',
        name: 'Phone',
        platform: 'ios',
        active_workspace_id: workspaceId,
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
        principal_id: principalId,
        owner_user_id: index === 0 ? ownerId : memberId,
        workspace_id: workspaceId,
        description: 'Seeded',
        ...(index === 0 ? { bench_id: 'studio' } : { agent_name: 'reviewer' }),
      }),
      rows.insert('apikey', {
        reference_id: principalId,
        key: `key-${tag}${index}`,
      }),
    ]);
  }
}
