import type { TrackerOwnerFields } from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubJson } from '#src/__tests__/support/fake-github.ts';
import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

/** A ticket's item in one Project: whether the Project has the priority field, and the values. */
export interface TicketItemValues {
  projectNumber: number;
  hasPriorityField?: boolean;
  priority?: string;
  dueDate?: string;
}

export const mappedFields: TrackerOwnerFields = {
  priorityField: 'Severity',
  dueDateField: 'Deadline',
};

const detailsReplySchema = z.looseObject({
  data: z.looseObject({
    nodes: z.array(
      z
        .looseObject({
          projectItems: z
            .looseObject({
              nodes: z.array(
                z.looseObject({
                  project: z.looseObject({
                    mappedPriority: z.json().optional(),
                  }),
                }),
              ),
            })
            .nullish(),
        })
        .nullable(),
    ),
  }),
});

/** Fake GitHubs whose tickets sit on Project items with the mapped priority and due date. */
export class TrackerFieldNodes {
  /** A sub-issue labelled `P3` with an item in each Project given. */
  static ticket(props: { number: number; items: TicketItemValues[] }) {
    return {
      ...TrackerNodes.ticket({ number: props.number, labels: ['P3'] }),
      projectItems: {
        nodes: props.items.map((item) => ({
          project: {
            id: `PVT_${String(item.projectNumber)}`,
            mappedPriority:
              item.hasPriorityField === false ? null : { name: 'Severity' },
          },
          updatedAt: '2026-11-20T09:00:00Z',
          status: null,
          priorityValue:
            item.priority === undefined ? null : { name: item.priority },
          dueValue: item.dueDate === undefined ? null : { date: item.dueDate },
        })),
      },
    };
  }

  /**
   * A page of Project items as a personal token reads them: the ticket `id` and a redacted item.
   * A Project without the priority field answers with GitHub's error for it beside the data.
   */
  static itemsPage(props: {
    id: string;
    endCursor: string | null;
    hasPriorityField?: boolean;
  }) {
    const lacksField = props.hasPriorityField === false;
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit(),
        node: {
          mappedPriority: lacksField ? null : { name: 'Severity' },
          items: {
            pageInfo: {
              hasNextPage: props.endCursor !== null,
              endCursor: props.endCursor,
            },
            nodes: [
              {
                priorityValue: lacksField ? null : { name: 'Sev 1' },
                dueValue: { date: '2026-12-31' },
                content: { id: props.id },
              },
              { priorityValue: null, dueValue: null, content: null },
            ],
          },
        },
      },
      errors: lacksField
        ? [TrackerFieldNodes.missingFieldError(['node', 'mappedPriority'])]
        : [],
    };
  }

  /** What GitHub says when `field(name:)` names a field the Project doesn't have. */
  static missingFieldError(path: (string | number)[]) {
    return {
      type: 'NOT_FOUND',
      path,
      message:
        'Could not resolve to a Unions::ProjectV2FieldConfiguration with the name Severity',
    };
  }

  /** Acme's Projects, each holding one epic with the tickets given, in the order given. */
  static organization(ticketsByProject: GithubJson[][]): FakeGithubGraphql {
    const items = ticketsByProject.map((tickets, index) => [
      TrackerNodes.epicItem({ number: index + 1, tickets }),
    ]);
    const github = TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () =>
            TrackerNodes.projects({
              nodes: items.map((_, index) =>
                TrackerNodes.project({ number: index + 1 }),
              ),
            }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: ({ variables }) =>
            TrackerNodes.epics({
              nodes:
                items[Number(String(variables['projectId']).slice(4)) - 1] ??
                [],
            }),
        }),
      items: () => items.flat(),
    });
    return github.on({
      operation: 'DashMappedTicketDetails',
      reply: ({ variables }) =>
        TrackerFieldNodes.withMissingFieldErrors(
          TrackerNodes.ticketDetails({
            items: items.flat(),
            ids: z.array(z.string()).parse(variables['ids']),
          }),
        ),
    });
  }

  private static withMissingFieldErrors(
    reply: ReturnType<typeof TrackerNodes.ticketDetails>,
  ) {
    const errors = detailsReplySchema
      .parse(reply)
      .data.nodes.flatMap((node, ticket) =>
        (node?.projectItems?.nodes ?? []).flatMap(({ project }, item) =>
          project.mappedPriority === null
            ? [
                TrackerFieldNodes.missingFieldError([
                  'nodes',
                  ticket,
                  'projectItems',
                  'nodes',
                  item,
                  'project',
                  'mappedPriority',
                ]),
              ]
            : [],
        ),
      );
    return { ...reply, errors };
  }
}
