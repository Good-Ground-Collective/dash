import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s objectives and how they are read. */
export class SeededObjectiveData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededObjectiveData.records(rows),
      ...SeededObjectiveData.settings(rows),
    ];
  }

  private static records(rows: SeededRows): string[] {
    const at = '2026-01-01T00:00:00Z';
    const node = { connectionId: rows.id(20), syncedAt: at };
    const listed = {
      ...node,
      title: 'Title',
      url: 'https://example.com',
      state: 'open',
      lastActivityAt: at,
      statusName: 'Todo',
      stage: 'todo',
    };
    return [
      rows.insert('objective_activity', {
        ...node,
        ticketNodeId: 'T',
        kind: 'comment',
        occurredAt: at,
        url: 'https://example.com',
      }),
      rows.insert('objective_detail', {
        ...node,
        nodeId: 'E',
        level: 'epic',
      }),
      rows.insert('objective_epic', { ...listed, nodeId: 'E' }),
      rows.insert('objective_initiative', { ...listed, nodeId: 'N' }),
      rows.insert('objective_placement', {
        ...node,
        initiativeNodeId: 'N',
        epicNodeId: 'E',
      }),
      rows.insert('objective_sync', {
        connectionId: rows.id(20),
        lastAttemptedAt: at,
      }),
      rows.insert('objective_ticket', {
        ...listed,
        nodeId: 'T',
        epicNodeId: 'E',
        position: 1,
      }),
    ];
  }

  private static settings(rows: SeededRows): string[] {
    const { workspaceId } = rows;
    const at = '2026-01-01T00:00:00Z';
    const node = { connectionId: rows.id(20), syncedAt: at };
    const scope = { connectionId: rows.id(20), scopeNodeId: 'E' };
    return [
      rows.insert('objective_ticket_dependency', {
        ...node,
        ticketNodeId: 'T',
        blockedByNodeId: 'T2',
      }),
      rows.insert('tracker_field_choice', {
        ...scope,
        kind: 'priority',
        fieldId: 'F',
        fieldName: 'Priority',
      }),
      rows.insert('tracker_priority_value', {
        ...scope,
        fieldId: 'F',
        rawValue: 'High',
      }),
      rows.insert('tracker_mapping', {
        id: rows.id(80),
        workspaceId: workspaceId,
        provider: 'github',
        scopeKey: 'github:acme',
      }),
      rows.insert('tracker_mapping_stage_value', {
        mappingId: rows.id(80),
        stage: 'todo',
        source: 'label',
        value: 'todo',
      }),
      rows.insert('tracker_mapping_seen_value', {
        mappingId: rows.id(80),
        kind: 'label',
        value: 'todo',
        ticketCount: 1,
      }),
      rows.insert('objective_overlay', {
        nodeId: 'E',
        workspaceId: workspaceId,
      }),
      rows.insert('objective_overlay_orphan', {
        nodeId: 'gone',
        workspaceId: workspaceId,
      }),
    ];
  }
}
