import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** One side's tracker mapping, with a placed value and a seen one. */
export class IsolationMappingRows {
  static statements(side: IsolationSide): string[] {
    const { rows, marker, workspaceId } = side;
    const mappingId = side.id(80);
    return [
      rows.insert('tracker_mapping', {
        id: mappingId,
        workspaceId,
        provider: 'github',
        scopeKey: `github:${marker}-org`,
      }),
      rows.insert('tracker_mapping_stage_value', {
        mappingId,
        stage: 'todo',
        source: 'label',
        value: `${marker} todo`,
      }),
      rows.insert('tracker_mapping_seen_value', {
        mappingId,
        kind: 'label',
        value: `${marker} todo`,
        ticketCount: 1,
      }),
    ];
  }
}
