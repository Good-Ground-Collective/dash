import type {
  Ticket,
  TicketActivity,
  TrackerOwnerFields,
} from '@dash/integrations-core';
import { z } from 'zod';

import { GithubFieldMapping } from '#src/contracts/github-ticket-fields/github-field-mapping.ts';
import {
  GithubItemFieldReading,
  type GithubItemFields,
} from '#src/contracts/github-ticket-fields/github-item-field-reading.ts';
import {
  githubTrackerQueries,
  ticketDetailsBatchSize,
} from '#src/contracts/github-tracker-queries.ts';
import { GithubTrackerRecords } from '#src/contracts/github-tracker-records.ts';
import {
  githubNoTicketDetail,
  type GithubTicketDetail,
  githubTicketDetailsDataSchema,
  type GithubTicketNode,
} from '#src/contracts/github-tracker-response.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';

const unreadableTicketErrors = new Set(['NOT_FOUND', 'FORBIDDEN']);

/** A sub-issue as its epic lists it, before the details query has added its labels, assignees and activity. */
export interface FoundTicket {
  node: GithubTicketNode;
  epicId: string;
  position: number;
  projectId: string;
  /** The login that owns the Project `projectId`, or null when its address names none. */
  ownerLogin: string | null;
}

/** Reads the mapped field values of tickets, keyed by ticket id. */
export interface TicketFieldReader {
  read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<Map<string, GithubItemFields>>;
}

const githubTicketDetailsPropsSchema = z.object({
  graphql: z.custom<GraphqlCall>((value) => value instanceof Function),
  fieldMapping: z.instanceof(GithubFieldMapping),
  personalFields: z
    .custom<TicketFieldReader>(
      (value) =>
        z.object({ read: z.instanceof(Function) }).safeParse(value).success,
    )
    .optional()
    .describe(
      'Reads the mapped values of a personal account’s tickets. Absent for an organization, whose values the details query reads.',
    ),
});

/**
 * The tickets found, with the labels, assignees and activity the details query adds, asked for
 * `ticketDetailsBatchSize` at a time with the installation token. Tickets of an owner with mapped
 * fields are asked for apart, one owner at a time, with those fields' values. A ticket deleted,
 * moved or hidden since the epics were read answers `null` and keeps empty details.
 */
export class GithubTicketDetails {
  private readonly graphql: GraphqlCall;
  private readonly fieldMapping: GithubFieldMapping;
  private readonly personalFields: TicketFieldReader | undefined;

  constructor(props: z.input<typeof githubTicketDetailsPropsSchema>) {
    const parsed = githubTicketDetailsPropsSchema.parse(props);
    this.graphql = parsed.graphql;
    this.fieldMapping = parsed.fieldMapping;
    this.personalFields = parsed.personalFields;
  }

  async read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<{ tickets: Ticket[]; activity: TicketActivity[] }> {
    const details = await this.details(found);
    const personal = await this.personalFields?.read(found);

    const tickets: Ticket[] = [];
    const activity: TicketActivity[] = [];
    for (const [id, ticket] of found) {
      const { node, epicId, position, projectId } = ticket;
      const detail = details.get(id) ?? githubNoTicketDetail;
      tickets.push(
        GithubTrackerRecords.ticket({
          node,
          detail,
          epicId,
          position,
          projectId,
          itemFields:
            personal === undefined
              ? this.installationFields({ ticket, detail })
              : personal.get(id),
        }),
      );
      activity.push(...GithubTrackerRecords.activity({ node, detail }));
    }
    return { tickets, activity };
  }

  private async details(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<Map<string, GithubTicketDetail>> {
    const groups = new Map<TrackerOwnerFields | undefined, string[]>();
    for (const [id, { ownerLogin }] of found) {
      const mapped =
        this.personalFields === undefined
          ? this.fieldMapping.of(ownerLogin)
          : undefined;
      const ids = groups.get(mapped) ?? [];
      groups.set(mapped, ids);
      ids.push(id);
    }

    const details = new Map<string, GithubTicketDetail>();
    for (const [mapped, ids] of groups) {
      for (let start = 0; start < ids.length; start += ticketDetailsBatchSize) {
        const batch = ids.slice(start, start + ticketDetailsBatchSize);
        for (const detail of await this.batch({ ids: batch, mapped })) {
          details.set(detail.id, detail);
        }
      }
    }
    return details;
  }

  private async batch(props: {
    ids: string[];
    mapped: TrackerOwnerFields | undefined;
  }): Promise<GithubTicketDetail[]> {
    const { ids, mapped } = props;
    const data = githubTicketDetailsDataSchema.parse(
      await this.graphql({
        ...(mapped === undefined
          ? { query: githubTrackerQueries.ticketDetails, variables: { ids } }
          : {
              query: githubTrackerQueries.mappedTicketDetails,
              variables: { ids, ...GithubFieldMapping.variablesOf(mapped) },
            }),
        tolerate: unreadableTicketErrors,
      }),
    );
    return data.nodes.filter((detail) => detail !== null);
  }

  private installationFields(props: {
    ticket: FoundTicket;
    detail: Pick<GithubTicketDetail, 'projectItems'>;
  }): GithubItemFields | undefined {
    const { ticket, detail } = props;
    const mapped = this.fieldMapping.of(ticket.ownerLogin);
    const item = detail.projectItems.find(
      ({ projectId }) => projectId === ticket.projectId,
    );
    return mapped === undefined || item === undefined
      ? undefined
      : GithubItemFieldReading.of({ mapped, ...item });
  }
}
