import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** One side's tracker mappings, with placed values and a seen one. */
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
        priorityField: `field-${marker}`,
        priorityFieldName: `${marker} priority`,
      }),
      rows.insert('tracker_mapping', {
        id: side.id(81),
        workspaceId,
        provider: 'github',
        scopeKey: `github:${marker}-cyorg`,
        priorityField: `field-${marker}`,
        priorityFieldName: `${marker} priority`,
      }),
      rows.insert('tracker_mapping_priority_value', {
        mappingId,
        priority: 'P1',
        value: `${marker} urgent`,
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
