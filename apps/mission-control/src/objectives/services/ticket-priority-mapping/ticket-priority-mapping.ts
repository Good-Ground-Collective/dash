import type { Ticket } from '@dash/integrations-core';
import { z } from 'zod';

import type { SeenPriorityValue } from '#src/objectives/contracts/field-mapping.ts';
import type {
  ObjectiveRecords,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import type { FieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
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
    connectionId: string;
    provider: string;
    records: ObjectiveRecords;
    tickets: readonly Ticket[];
    transaction?: Transaction | undefined;
  }): Promise<ObjectiveRecords> {
    const { connectionId, records, transaction } = props;
    await this.fieldMappings.recordSeen({
      connectionId,
      values: StoredTicketPriorityMapping.seen(props.tickets),
      transaction,
    });
    const fieldsOf = await this.resolver.for(props);
    const rawRead = new Set(
      props.tickets
        .filter(({ priorityFieldId }) => priorityFieldId !== undefined)
        .map(({ externalId }) => externalId),
    );
    const mapped = (ticket: TicketRecord): TicketRecord => {
      const scope = FieldMappingScopes.spaceKeyOf(ticket.url);
      if (!rawRead.has(ticket.nodeId) || scope === undefined) {
        return ticket;
      }
      const priority =
        ticket.priorityRaw === null
          ? null
          : fieldsOf(scope).priorityOf(ticket.priorityRaw);
      return { ...ticket, priority };
    };
    return { ...records, tickets: records.tickets.map(mapped) };
  }

  private static seen(tickets: readonly Ticket[]): SeenPriorityValue[] {
    return tickets.flatMap(({ url, priorityFieldId, priorityRaw }) => {
      const scopeNodeId = FieldMappingScopes.spaceKeyOf(url);
      return scopeNodeId === undefined ||
        priorityFieldId === undefined ||
        priorityRaw === undefined ||
        priorityRaw === null
        ? []
        : [{ scopeNodeId, fieldId: priorityFieldId, rawValue: priorityRaw }];
    });
  }
}
