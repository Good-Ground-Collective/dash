import { DistinctObjectives } from '#src/objectives/definitions/distinct-objectives/distinct-objectives.ts';

/** One connection's records by node id, with a ticket and its activity under each epic. */
export class HeldConnections {
  static connection(props: {
    site?: string;
    provider?: string;
    lastError?: string | undefined;
    initiatives?: string[];
    epics?: string[];
    /** `[initiative, epic]` pairs. */
    placements?: [string, string][];
  }) {
    const epics = props.epics ?? [];
    return {
      provider: props.provider ?? 'jira',
      site: props.site ?? 'acme.atlassian.net',
      lastError: props.lastError ?? null,
      records: {
        initiatives: (props.initiatives ?? []).map((nodeId) => ({ nodeId })),
        epics: epics.map((nodeId) => ({ nodeId })),
        placements: (props.placements ?? []).map(
          ([initiativeNodeId, epicNodeId]) => ({
            initiativeNodeId,
            epicNodeId,
          }),
        ),
        tickets: epics.map((epicNodeId) => ({
          nodeId: `ticket-of-${epicNodeId}`,
          epicNodeId,
          position: 0,
          assignees: [],
          title: 'Ticket',
          url: 'https://acme.atlassian.net/browse/APP-1',
          state: 'open' as const,
          statusName: 'To do',
          stage: 'todo' as const,
          priority: null,
          priorityRaw: null,
          priorityFieldId: null,
          sandbox: null,
          dueDate: null,
          lastActivityAt: '2026-12-01T00:00:00Z',
          scopeKey: null,
          statusLabels: null,
          projectStatus: null,
          statusCategory: null,
        })),
        activity: epics.map((epicNodeId) => ({
          ticketNodeId: `ticket-of-${epicNodeId}`,
          kind: 'commented' as const,
          occurredAt: '2026-12-01T00:00:00Z',
          actor: null,
          url: 'https://acme.atlassian.net/browse/APP-1',
        })),
      },
    };
  }

  static distinct(
    connections: ReturnType<typeof HeldConnections.connection>[],
  ) {
    return DistinctObjectives.of(connections).map(({ records }) => ({
      initiatives: records.initiatives.map(({ nodeId }) => nodeId),
      epics: records.epics.map(({ nodeId }) => nodeId),
      placements: records.placements.map(({ initiativeNodeId, epicNodeId }) => [
        initiativeNodeId,
        epicNodeId,
      ]),
      activity: records.activity.map(({ ticketNodeId }) => ticketNodeId),
      tickets: records.tickets.length,
    }));
  }
}
