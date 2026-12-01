import type { Ticket, TicketActivity } from '@dash/integrations-core';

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
}

/** The tickets found, with the labels, assignees and activity the details query adds, asked for `ticketDetailsBatchSize` at a time with the installation token. A ticket deleted, moved or hidden since the epics were read answers `null` and keeps empty details. */
export class GithubTicketDetails {
  private readonly graphql: GraphqlCall;

  constructor(props: { graphql: GraphqlCall }) {
    this.graphql = props.graphql;
  }

  async read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<{ tickets: Ticket[]; activity: TicketActivity[] }> {
    const ids = [...found.keys()];
    const details = new Map<string, GithubTicketDetail>();

    for (let start = 0; start < ids.length; start += ticketDetailsBatchSize) {
      const data = githubTicketDetailsDataSchema.parse(
        await this.graphql({
          query: githubTrackerQueries.ticketDetails,
          variables: { ids: ids.slice(start, start + ticketDetailsBatchSize) },
          tolerate: unreadableTicketErrors,
        }),
      );
      for (const detail of data.nodes) {
        if (detail !== null) {
          details.set(detail.id, detail);
        }
      }
    }

    const tickets: Ticket[] = [];
    const activity: TicketActivity[] = [];
    for (const [id, { node, epicId, position, projectId }] of found) {
      const detail = details.get(id) ?? githubNoTicketDetail;
      tickets.push(
        GithubTrackerRecords.ticket({
          node,
          detail,
          epicId,
          position,
          projectId,
        }),
      );
      activity.push(...GithubTrackerRecords.activity({ node, detail }));
    }
    return { tickets, activity };
  }
}
