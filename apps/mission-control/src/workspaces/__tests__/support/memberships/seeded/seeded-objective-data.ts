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
    const node = { connection_id: rows.id(20), synced_at: at };
    const listed = {
      ...node,
      title: 'Title',
      url: 'https://example.com',
      state: 'open',
      last_activity_at: at,
      status_name: 'Todo',
      stage: 'todo',
    };
    return [
      rows.insert('objective_activity', {
        ...node,
        ticket_node_id: 'T',
        kind: 'comment',
        occurred_at: at,
        url: 'https://example.com',
      }),
      rows.insert('objective_detail', {
        ...node,
        node_id: 'E',
        level: 'epic',
      }),
      rows.insert('objective_epic', { ...listed, node_id: 'E' }),
      rows.insert('objective_initiative', { ...listed, node_id: 'N' }),
      rows.insert('objective_placement', {
        ...node,
        initiative_node_id: 'N',
        epic_node_id: 'E',
      }),
      rows.insert('objective_sync', {
        connection_id: rows.id(20),
        last_attempted_at: at,
      }),
      rows.insert('objective_ticket', {
        ...listed,
        node_id: 'T',
        epic_node_id: 'E',
        position: 1,
      }),
    ];
  }

  private static settings(rows: SeededRows): string[] {
    const { workspaceId } = rows;
    const at = '2026-01-01T00:00:00Z';
    const node = { connection_id: rows.id(20), synced_at: at };
    const scope = { connection_id: rows.id(20), scope_node_id: 'E' };
    return [
      rows.insert('objective_ticket_dependency', {
        ...node,
        ticket_node_id: 'T',
        blocked_by_node_id: 'T2',
      }),
      rows.insert('tracker_field_choice', {
        ...scope,
        kind: 'priority',
        field_id: 'F',
        field_name: 'Priority',
      }),
      rows.insert('tracker_priority_value', {
        ...scope,
        field_id: 'F',
        raw_value: 'High',
      }),
      rows.insert('tracker_status_stage', {
        ...scope,
        status_name: 'Todo',
        default_stage: 'todo',
      }),
      rows.insert('objective_overlay', {
        node_id: 'E',
        workspace_id: workspaceId,
      }),
      rows.insert('objective_overlay_orphan', {
        node_id: 'gone',
        workspace_id: workspaceId,
      }),
    ];
  }
}
