import { OverriddenStageMapping } from '@dash/integrations-core';
import { z } from 'zod';

import { FixedStageMapping } from '#src/objectives/definitions/fixed-stage-mapping/fixed-stage-mapping.ts';
import { StatusScopes } from '#src/objectives/definitions/status-scopes/status-scopes.ts';
import type {
  ObjectiveRecords,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';
import type {
  SeenStatus,
  StatusStageOverride,
} from '#src/objectives/contracts/status-stages.ts';

const statusScopedRecordsPropsSchema = z.object({
  provider: z.string().min(1),
  records: z.custom<ObjectiveRecords>(),
});

interface StatusCarrier {
  state: 'open' | 'closed';
  statusName: string;
  stage: SeenStatus['defaultStage'];
}

/**
 * One read’s objectives with each status filed under the Jira site or GitHub Project it
 * belongs to, which is the list members of the workspace map on Settings. A Jira site maps every initiative,
 * epic and ticket by one list. A GitHub Project maps its open epics and tickets; the Project
 * itself, a closed issue and anything outside a Project have no Status to map. An epic in
 * several Projects belongs to the first one, the Project whose Status the tracker read, and so
 * do its tickets.
 */
export class StatusScopedRecords {
  private readonly provider: string;
  private readonly records: ObjectiveRecords;
  private readonly projectOfEpic: ReadonlyMap<string, string>;

  constructor(props: z.input<typeof statusScopedRecordsPropsSchema>) {
    const parsed = statusScopedRecordsPropsSchema.parse(props);
    this.provider = parsed.provider;
    this.records = parsed.records;
    this.projectOfEpic = StatusScopedRecords.owningProjects(
      this.records.placements,
    );
  }

  /** Each distinct status of the read, with the stage the default rules gave it. */
  statuses(): SeenStatus[] {
    const seen = new Map<string, SeenStatus>();
    for (const { scopeNodeId, status } of this.carriers()) {
      seen.set(StatusScopedRecords.key(scopeNodeId, status.statusName), {
        scopeNodeId,
        statusName: status.statusName,
        defaultStage: status.stage,
      });
    }
    return [...seen.values()];
  }

  /** The read with every status with a chosen stage moved to it. */
  withOverrides(overrides: readonly StatusStageOverride[]): ObjectiveRecords {
    const restaged = <T extends StatusCarrier>(
      record: T,
      scopeNodeId: string | null,
    ): T => {
      if (scopeNodeId === null) {
        return record;
      }
      const stage = new OverriddenStageMapping({
        overrides: new Map(
          overrides.flatMap((override) =>
            override.scopeNodeId === scopeNodeId
              ? [[override.statusName, override.stage] as const]
              : [],
          ),
        ),
        fallback: new FixedStageMapping({ stage: record.stage }),
      }).stageOf({ name: record.statusName, category: null });
      return { ...record, stage };
    };
    const { initiatives, epics, tickets } = this.records;

    return {
      ...this.records,
      initiatives: initiatives.map((record) =>
        restaged(record, this.initiativeScope()),
      ),
      epics: epics.map((record) => restaged(record, this.epicScope(record))),
      tickets: tickets.map((record) =>
        restaged(record, this.ticketScope(record)),
      ),
    };
  }

  private carriers(): { scopeNodeId: string; status: StatusCarrier }[] {
    const { initiatives, epics, tickets } = this.records;
    const found = [
      ...initiatives.map((status) => ({
        scopeNodeId: this.initiativeScope(),
        status,
      })),
      ...epics.map((status) => ({
        scopeNodeId: this.epicScope(status),
        status,
      })),
      ...tickets.map((status) => ({
        scopeNodeId: this.ticketScope(status),
        status,
      })),
    ];
    return found.flatMap(({ scopeNodeId, status }) =>
      scopeNodeId === null ? [] : [{ scopeNodeId, status }],
    );
  }

  private initiativeScope(): string | null {
    return StatusScopes.isSiteWide(this.provider)
      ? StatusScopes.SITE_WIDE
      : null;
  }

  private epicScope(epic: StatusCarrier & { nodeId: string }): string | null {
    if (StatusScopes.isSiteWide(this.provider)) {
      return StatusScopes.SITE_WIDE;
    }
    return epic.state === 'open'
      ? (this.projectOfEpic.get(epic.nodeId) ?? null)
      : null;
  }

  private ticketScope(ticket: TicketRecord): string | null {
    if (StatusScopes.isSiteWide(this.provider)) {
      return StatusScopes.SITE_WIDE;
    }
    return ticket.state === 'open'
      ? (this.projectOfEpic.get(ticket.epicNodeId) ?? null)
      : null;
  }

  private static owningProjects(
    placements: ObjectiveRecords['placements'],
  ): ReadonlyMap<string, string> {
    const owners = new Map<string, string>();
    for (const { epicNodeId, initiativeNodeId } of placements) {
      if (!owners.has(epicNodeId)) {
        owners.set(epicNodeId, initiativeNodeId);
      }
    }
    return owners;
  }

  private static key(scopeNodeId: string, statusName: string): string {
    return JSON.stringify([scopeNodeId, statusName]);
  }
}
