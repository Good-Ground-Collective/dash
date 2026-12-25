import type { TrackerOwnerFields } from '@dash/integrations-core';
import { z } from 'zod';

import { GithubFieldMapping } from '#src/contracts/github-ticket-fields/github-field-mapping.ts';
import {
  GithubItemFieldReading,
  type GithubItemFields,
} from '#src/contracts/github-ticket-fields/github-item-field-reading.ts';
import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import { githubProjectTicketFieldsDataSchema } from '#src/contracts/github-ticket-fields/github-project-item-schemas.ts';
import { missingMappedPriorityField } from '#src/contracts/github-ticket-fields/github-ticket-fields-tolerance.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';
import type { FoundTicket } from '#src/services/github-task-tracker/github-ticket-details.ts';

const itemPageSize = 100;
const maxItemPages = 10;

const personalGithubTicketFieldsPropsSchema = z.object({
  token: z.custom<GraphqlCall>((value) => value instanceof Function),
  fieldMapping: z.instanceof(GithubFieldMapping),
});

/** Reads the mapped field values of tickets, keyed by ticket id. */
export interface TicketFieldReader {
  read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<Map<string, GithubItemFields>>;
}

/**
 * The mapped values of a personal account's tickets, which the installation can't see. The
 * person's token pages through each Project's items until every ticket wanted from it is met,
 * for at most `maxItemPages` pages of `itemPageSize`. A ticket past them gets no mapped values,
 * which leaves no list short, so the read is not marked truncated.
 */
export class PersonalGithubTicketFields implements TicketFieldReader {
  private readonly token: GraphqlCall;
  private readonly fieldMapping: GithubFieldMapping;

  constructor(props: z.input<typeof personalGithubTicketFieldsPropsSchema>) {
    const parsed = personalGithubTicketFieldsPropsSchema.parse(props);
    this.token = parsed.token;
    this.fieldMapping = parsed.fieldMapping;
  }

  async read(
    found: ReadonlyMap<string, FoundTicket>,
  ): Promise<Map<string, GithubItemFields>> {
    const fields = new Map<string, GithubItemFields>();
    const projects = new Map<
      string,
      { mapped: TrackerOwnerFields; wanted: Set<string> }
    >();
    for (const [ticketId, { projectId, ownerLogin }] of found) {
      const mapped = this.fieldMapping.of(ownerLogin);
      if (mapped !== undefined) {
        const project = projects.get(projectId) ?? {
          mapped,
          wanted: new Set(),
        };
        projects.set(projectId, project);
        project.wanted.add(ticketId);
      }
    }

    for (const [projectId, project] of projects) {
      await this.readProject({ projectId, ...project, fields });
    }
    return fields;
  }

  private async readProject(props: {
    projectId: string;
    mapped: TrackerOwnerFields;
    wanted: Set<string>;
    fields: Map<string, GithubItemFields>;
  }): Promise<void> {
    const { mapped, wanted, fields } = props;
    let after: string | null = null;

    for (let page = 0; page < maxItemPages; page += 1) {
      const data = githubProjectTicketFieldsDataSchema.parse(
        await this.token({
          query: githubTrackerQueries.projectTicketFields,
          variables: {
            projectId: props.projectId,
            first: itemPageSize,
            after,
            ...GithubFieldMapping.variablesOf(mapped),
          },
          tolerateNested: missingMappedPriorityField,
        }),
      );
      const project = data.node;
      if (project === null) {
        return;
      }
      for (const { content, priorityValue, dueValue } of project.items.nodes) {
        const ticketId = content?.id;
        if (ticketId !== undefined && wanted.delete(ticketId)) {
          fields.set(
            ticketId,
            GithubItemFieldReading.of({
              mapped,
              hasPriorityField: project.mappedPriority?.name !== undefined,
              priorityRaw: priorityValue,
              dueDate: dueValue,
            }),
          );
        }
      }

      after = project.items.pageInfo.endCursor;
      if (
        wanted.size === 0 ||
        !project.items.pageInfo.hasNextPage ||
        after === null
      ) {
        return;
      }
    }
  }
}
