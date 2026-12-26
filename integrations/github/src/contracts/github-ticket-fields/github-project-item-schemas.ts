import { z } from 'zod';

import { githubRateLimitSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

/** A single-select value of a Project item, such as its Status. Null when it has none. */
export const githubSelectedNameSchema = z
  .object({ name: z.string().nullish() })
  .nullish()
  .transform((value) => value?.name ?? null);

const mappedProjectFieldSchema = z
  .object({ name: z.string().optional() })
  .nullish()
  .describe(
    'The Project’s single-select field of the mapped priority name. Null or empty when it has none.',
  );

const itemDueDateSchema = z
  .object({ date: z.iso.date().nullish() })
  .nullish()
  .transform((value) => value?.date ?? null);

export const githubTicketProjectItemsSchema = z
  .object({
    nodes: z.array(
      z.object({
        project: z
          .object({
            id: z.string().min(1),
            mappedPriority: mappedProjectFieldSchema,
          })
          .nullable(),
        updatedAt: z.iso.datetime({ offset: true }),
        status: githubSelectedNameSchema,
        priorityValue: githubSelectedNameSchema,
        dueValue: itemDueDateSchema,
      }),
    ),
  })
  .nullish()
  .transform((items) =>
    (items?.nodes ?? []).flatMap(
      ({ project, updatedAt, status, priorityValue, dueValue }) =>
        project === null
          ? []
          : [
              {
                projectId: project.id,
                updatedAt,
                status,
                hasPriorityField: project.mappedPriority?.name !== undefined,
                priorityRaw: priorityValue,
                dueDate: dueValue,
              },
            ],
    ),
  )
  .describe(
    'The ticket’s item in each Project it sits on, with when the item last changed, its Status and the values of the mapped fields. A Project the installation can’t read is left out.',
  );

export const githubProjectTicketFieldsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  node: z
    .object({
      mappedPriority: mappedProjectFieldSchema,
      items: z.object({
        pageInfo: z.object({
          hasNextPage: z.boolean(),
          endCursor: z.string().nullable(),
        }),
        nodes: z.array(
          z.object({
            priorityValue: githubSelectedNameSchema,
            dueValue: itemDueDateSchema,
            content: z.object({ id: z.string().min(1).optional() }).nullable(),
          }),
        ),
      }),
    })
    .nullable(),
});
