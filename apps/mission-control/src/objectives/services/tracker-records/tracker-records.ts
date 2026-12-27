import type {
  Epic,
  Initiative,
  Ticket,
  TrackerSnapshot,
} from '@dash/integrations-core';

import type {
  DependencyRecord,
  DetailRecord,
  InitiativeRecord,
  ObjectiveRecords,
  PlacementRecord,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';

/** A tracker's provider-neutral snapshot in the shape of the objective tables. An epic with no initiative is kept, so followed work that sits in no initiative still shows; one placed only in initiatives the read didn't return is dropped. */
export class TrackerRecords {
  static from(snapshot: TrackerSnapshot): ObjectiveRecords {
    const initiativeIds = new Set(
      snapshot.initiatives.map(({ externalId }) => externalId),
    );
    const epics = snapshot.epics.filter(
      ({ initiativeIds: placed }) =>
        placed.length === 0 || placed.some((id) => initiativeIds.has(id)),
    );
    const epicIds = new Set(epics.map(({ externalId }) => externalId));
    const tickets = snapshot.tickets.flatMap(
      ({ epicId, position, ...ticket }) =>
        epicId === null || position === null || !epicIds.has(epicId)
          ? []
          : [{ ...ticket, epicId, position }],
    );
    const ticketIds = new Set(tickets.map(({ externalId }) => externalId));

    return {
      initiatives: snapshot.initiatives.map((initiative) =>
        TrackerRecords.objective(initiative),
      ),
      epics: epics.map((epic) => TrackerRecords.objective(epic)),
      placements: TrackerRecords.placements({ epics, initiativeIds }),
      tickets: tickets.map((ticket) => TrackerRecords.ticket(ticket)),
      dependencies: TrackerRecords.dependencies(tickets),
      activity: snapshot.activity
        .filter(({ ticketId }) => ticketIds.has(ticketId))
        .map(({ ticketId, ...activity }) => ({
          ...activity,
          ticketNodeId: ticketId,
        })),
      details: TrackerRecords.details({
        initiatives: snapshot.initiatives,
        epics,
      }),
    };
  }

  /** An initiative's row and an epic's hold the same fields. */
  private static objective(objective: Initiative | Epic): InitiativeRecord {
    return {
      nodeId: objective.externalId,
      title: objective.title,
      url: objective.url,
      state: objective.state,
      statusName: objective.statusName,
      stage: objective.stage,
      statusCategory: objective.statusCategory,
      priority: objective.priority,
      dueDate: objective.dueDate,
      lastActivityAt: objective.lastActivityAt,
      scopeKey: objective.scopeKey,
      statusLabels: objective.labels,
      projectStatus: objective.projectStatus,
    };
  }

  private static placements(props: {
    epics: readonly Epic[];
    initiativeIds: ReadonlySet<string>;
  }): PlacementRecord[] {
    return props.epics.flatMap((epic) =>
      epic.initiativeIds
        .filter((id) => props.initiativeIds.has(id))
        .map((initiativeNodeId) => ({
          initiativeNodeId,
          epicNodeId: epic.externalId,
        })),
    );
  }

  /** The blocked-by edges between the tickets kept; a blocker that isn't one of them is dropped. */
  private static dependencies(tickets: readonly Ticket[]): DependencyRecord[] {
    const ticketIds = new Set(tickets.map(({ externalId }) => externalId));
    return tickets.flatMap(({ externalId, blockedByIds }) =>
      blockedByIds
        .filter((id) => ticketIds.has(id))
        .map((blockedByNodeId) => ({
          ticketNodeId: externalId,
          blockedByNodeId,
        })),
    );
  }

  private static details(props: {
    initiatives: readonly Initiative[];
    epics: readonly Epic[];
  }): DetailRecord[] {
    return [...props.initiatives, ...props.epics].map((objective) =>
      TrackerRecords.detail(objective),
    );
  }

  private static detail(objective: Initiative | Epic): DetailRecord {
    return {
      nodeId: objective.externalId,
      level: objective.level,
      description: objective.description,
      engineer: objective.engineer,
      sandbox: objective.sandbox ?? null,
    };
  }

  private static ticket(
    ticket: Ticket & { epicId: string; position: number },
  ): TicketRecord {
    return {
      nodeId: ticket.externalId,
      epicNodeId: ticket.epicId,
      position: ticket.position,
      assignees: ticket.assignees,
      title: ticket.title,
      url: ticket.url,
      state: ticket.state,
      statusName: ticket.statusName,
      stage: ticket.stage,
      statusCategory: ticket.statusCategory,
      priority: ticket.priority,
      dueDate: ticket.dueDate,
      priorityRaw: ticket.priorityRaw ?? null,
      priorityFieldId: ticket.priorityFieldId ?? null,
      sandbox: ticket.sandbox ?? null,
      lastActivityAt: ticket.lastActivityAt,
      scopeKey: ticket.scopeKey,
      statusLabels: ticket.labels,
      projectStatus: ticket.projectStatus,
    };
  }
}
