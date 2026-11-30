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
import type { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';

/** A sub-issue as its epic lists it, before the details query has added its labels, assignees and activity. */
export interface FoundTicket {
  node: GithubTicketNode;
  epicId: string;
  position: number;
}

/** The tickets found, with the labels, assignees and activity the details query adds, asked for `ticketDetailsBatchSize` at a time with the installation token. Each query waits for room in `budget` and is counted against it. */
export class GithubTicketDetails {
  private readonly graphql: GraphqlCall;
  private readonly budget: GithubReadBudget;

  constructor(props: { graphql: GraphqlCall; budget: GithubReadBudget }) {
    this.graphql = props.graphql;
    this.budget = props.budget;
  }

  async read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<{ tickets: Ticket[]; activity: TicketActivity[] }> {
    const ids = [...found.keys()];
    const details = new Map<string, GithubTicketDetail>();

    for (let start = 0; start < ids.length; start += ticketDetailsBatchSize) {
      this.budget.assertRoom();
      const data = githubTicketDetailsDataSchema.parse(
        await this.graphql({
          query: githubTrackerQueries.ticketDetails,
          variables: { ids: ids.slice(start, start + ticketDetailsBatchSize) },
        }),
      );
      this.budget.record(data.rateLimit);
      for (const detail of data.nodes) {
        if (detail !== null) {
          details.set(detail.id, detail);
        }
      }
    }

    const tickets: Ticket[] = [];
    const activity: TicketActivity[] = [];
    for (const [id, { node, epicId, position }] of found) {
      const detail = details.get(id) ?? githubNoTicketDetail;
      tickets.push(
        GithubTrackerRecords.ticket({ node, detail, epicId, position }),
      );
      activity.push(...GithubTrackerRecords.activity({ node, detail }));
    }
    return { tickets, activity };
  }
}
