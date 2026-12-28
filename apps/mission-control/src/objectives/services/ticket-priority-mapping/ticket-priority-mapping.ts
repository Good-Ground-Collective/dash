import type { Priority, Ticket } from '@dash/integrations-core';
import { z } from 'zod';

import type { SeenPriorityValue } from '#src/objectives/contracts/field-mapping.ts';
import type {
  ObjectiveRecords,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import type {
  FieldMappingResolver,
  ScopeFields,
} from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const storedTicketPriorityMappingPropsSchema = z.object({
  fieldMappings: z.custom<Pick<FieldMappingRepository, 'recordSeen'>>(),
  resolver: z.custom<Pick<FieldMappingResolver, 'for'>>(),
});

/** Gives each ticket of a read the priority its owner's mapping makes of the tracker's value. */
export interface TicketPriorityMapping {
  /**
   * Remembers the priority values `tickets` were read with and returns `records` with the
   * priority of each mapped. A ticket whose tracker reports no raw value keeps its priority.
   */
  apply(props: {
    workspaceId: string;
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    tickets: readonly Ticket[];
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords>;
}

export class StoredTicketPriorityMapping implements TicketPriorityMapping {
  private readonly fieldMappings: Pick<FieldMappingRepository, 'recordSeen'>;
  private readonly resolver: Pick<FieldMappingResolver, 'for'>;

  constructor(props: z.input<typeof storedTicketPriorityMappingPropsSchema>) {
    const parsed = storedTicketPriorityMappingPropsSchema.parse(props);
    this.fieldMappings = parsed.fieldMappings;
    this.resolver = parsed.resolver;
  }

  async apply(props: {
    workspaceId: string;
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    tickets: readonly Ticket[];
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords> {
    const { connectionId, records, transaction } = props;
    const scopes = StoredTicketPriorityMapping.scopesOf(records);
    await this.fieldMappings.recordSeen({
      workspaceId: props.workspaceId,
      connectionId,
      values: StoredTicketPriorityMapping.seen({
        tickets: props.tickets,
        scopes,
      }),
      transaction,
    });

    const fieldsOf = await this.resolver.for(props);
    const readFrom = new Map(
      props.tickets.map((ticket) => [
        ticket.externalId,
        ticket.priorityFieldId,
      ]),
    );

    const mapped = (ticket: TicketRecord): TicketRecord => {
      const scope = scopes.get(ticket.nodeId);
      const fieldId = readFrom.get(ticket.nodeId);
      if (fieldId === undefined || scope === undefined) {
        return ticket;
      }
      const priority = StoredTicketPriorityMapping.priorityOf({
        raw: ticket.priorityRaw,
        fieldId,
        fields: fieldsOf(scope),
      });
      return { ...ticket, priority };
    };
    return { ...records, tickets: records.tickets.map(mapped) };
  }

  /** A value of a field the space no longer reads takes the default rule, never its overrides. */
  private static priorityOf(props: {
    raw: string | null;
    fieldId: string;
    fields: ScopeFields;
  }): Priority | null {
    if (props.raw === null) {
      return null;
    }
    return props.fieldId === props.fields.priorityField?.id
      ? props.fields.priorityOf(props.raw)
      : PriorityDefaults.of(props.raw);
  }

  /**
   * Each ticket's scope: a Jira ticket's space key, and for a GitHub ticket the login that owns
   * the first Project its epic is placed in.
   */
  private static scopesOf(records: ObjectiveRecords): Map<string, string> {
    const projectUrls = new Map(
      records.initiatives.map(({ nodeId, url }) => [nodeId, url]),
    );

    const owners = new Map<string, string | undefined>();
    for (const { epicNodeId, initiativeNodeId } of records.placements) {
      if (!owners.has(epicNodeId)) {
        const url = projectUrls.get(initiativeNodeId) ?? '';
        owners.set(epicNodeId, FieldMappingScopes.ownerLoginOf(url));
      }
    }

    return new Map(
      records.tickets.flatMap(({ nodeId, url, epicNodeId }) => {
        const scope =
          FieldMappingScopes.spaceKeyOf(url) ?? owners.get(epicNodeId);
        return scope === undefined ? [] : [[nodeId, scope] as const];
      }),
    );
  }

  private static seen(props: {
    tickets: readonly Ticket[];
    scopes: ReadonlyMap<string, string>;
  }): SeenPriorityValue[] {
    return props.tickets.flatMap(
      ({ externalId, priorityFieldId, priorityRaw }) => {
        const scopeNodeId = props.scopes.get(externalId);
        return scopeNodeId === undefined ||
          priorityFieldId === undefined ||
          priorityRaw === undefined ||
          priorityRaw === null
          ? []
          : [{ scopeNodeId, fieldId: priorityFieldId, rawValue: priorityRaw }];
      },
    );
  }
}
