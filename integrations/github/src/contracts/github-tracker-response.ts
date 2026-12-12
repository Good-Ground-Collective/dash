import type { Priority } from '@dash/integrations-core';
import { z } from 'zod';

import { githubEpicAssigneesSchema } from '#src/contracts/github-epic-assignees.ts';
import { githubRateLimitSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

const priorityPattern = /^\s*P(?<rank>[123])\b/iu;
const priorities: readonly Priority[] = ['P1', 'P2', 'P3'];

const timestampSchema = z.iso.datetime({ offset: true });

/** `P1`, `P2` or `P3` from the start of a name, such as a `P1` label or a `P2 - Soon` option. */
const priorityNameSchema = z.string().transform((name): Priority | null => {
  const rank = priorityPattern.exec(name)?.groups?.['rank'];
  return rank === undefined ? null : (priorities[Number(rank) - 1] ?? null);
});

const labelsSchema = z
  .object({ nodes: z.array(z.object({ name: z.string() })) })
  .transform(({ nodes }) => {
    const names = nodes.map(({ name }) => name);
    const ranked = names
      .map((name) => priorityNameSchema.parse(name))
      .filter((priority) => priority !== null)
      .toSorted();
    return {
      epic: names.some((name) => name.toLowerCase() === 'epic'),
      priority: ranked[0] ?? null,
    };
  });

const issueStateSchema = z
  .enum(['OPEN', 'CLOSED'])
  .transform((state) => state.toLowerCase())
  .pipe(z.enum(['open', 'closed']));

const actorSchema = z
  .object({ login: z.string().min(1) })
  .nullable()
  .transform((author) => author?.login ?? null);

const issueSchema = z.object({
  id: z.string().min(1),
  number: z.int().positive(),
  title: z.string().min(1),
  url: z.url(),
  state: issueStateSchema,
  stateReason: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'Why GitHub closed the issue, such as COMPLETED or NOT_PLANNED. Null while open.',
    ),
  closedAt: timestampSchema.nullable(),
  updatedAt: timestampSchema,
});

const projectStatusNameSchema = z
  .object({ name: z.string().nullish() })
  .nullish()
  .transform((value) => value?.name ?? null);

const noLabels = { epic: false, priority: null };

/** What a sub-issue shows when the details query has no answer for it. */
export const githubNoTicketDetail = {
  labels: noLabels,
  projectItems: [],
  assignees: [],
  comments: { nodes: [] },
  closedByPullRequestsReferences: null,
};

export const githubTicketNodeSchema = issueSchema;

/** What the second query adds to a sub-issue: the connections GitHub prices once per parent. */
export const githubTicketDetailSchema = z.object({
  id: z.string().min(1),
  labels: labelsSchema.nullable().transform((labels) => labels ?? noLabels),
  projectItems: z
    .object({
      nodes: z.array(
        z.object({
          project: z.object({ id: z.string().min(1) }).nullable(),
          status: projectStatusNameSchema,
        }),
      ),
    })
    .nullish()
    .transform((items) =>
      (items?.nodes ?? []).flatMap(({ project, status }) =>
        project === null || status === null || status === undefined
          ? []
          : [{ projectId: project.id, name: status }],
      ),
    )
    .describe(
      'The Status of the ticket in each Project it sits on. A Project the ticket has no Status in, or one the installation can’t read, is left out.',
    ),
  assignees: z
    .object({ nodes: z.array(z.object({ login: z.string().min(1) })) })
    .transform(({ nodes }) => nodes.map(({ login }) => login)),
  comments: z.object({
    nodes: z.array(
      z.object({
        url: z.url(),
        createdAt: timestampSchema,
        author: actorSchema,
      }),
    ),
  }),
  closedByPullRequestsReferences: z
    .object({
      nodes: z.array(
        z.object({
          url: z.url(),
          mergedAt: timestampSchema.nullable(),
          author: actorSchema,
        }),
      ),
    })
    .nullable(),
});

const epicContentSchema = z
  .discriminatedUnion('__typename', [
    issueSchema.extend({
      __typename: z.literal('Issue'),
      labels: labelsSchema.nullable().transform((labels) => labels ?? noLabels),
      body: z
        .string()
        .nullish()
        .transform((body) => body ?? null)
        .describe('The issue body as Markdown. Null when GitHub sends none.'),
      assignees: githubEpicAssigneesSchema,
      subIssues: z.object({
        totalCount: z.int().nonnegative(),
        nodes: z.array(githubTicketNodeSchema),
      }),
    }),
    z.object({ __typename: z.enum(['DraftIssue', 'PullRequest']) }),
  ])
  .transform((content) => {
    if (content.__typename !== 'Issue') {
      return null;
    }
    const { __typename: typename, ...issue } = content;
    return issue;
  });

const itemPrioritySchema = z
  .object({ name: z.string().nullish() })
  .nullable()
  .transform((value) =>
    value?.name === undefined || value.name === null
      ? null
      : priorityNameSchema.parse(value.name),
  );

const itemTargetDateSchema = z
  .object({ date: z.iso.date().nullish() })
  .nullable()
  .transform((value) => value?.date ?? null);

export const githubEpicItemSchema = z.object({
  priority: itemPrioritySchema,
  status: projectStatusNameSchema.describe(
    'The Project’s Status option for the item. Null when the Project has no Status field or the item has no value.',
  ),
  targetDate: itemTargetDateSchema,
  content: epicContentSchema
    .nullable()
    .describe(
      'Null for a draft or pull request, or when the App can’t see the repository the issue is in.',
    ),
});

export const githubItemReferenceSchema = z
  .object({
    type: z.string(),
    priority: itemPrioritySchema,
    status: projectStatusNameSchema,
    targetDate: itemTargetDateSchema,
    content: z
      .object({ __typename: z.string(), id: z.string().min(1).optional() })
      .nullable(),
  })
  .transform(({ type, priority, status, targetDate, content }) => ({
    priority,
    status,
    targetDate,
    issueId:
      type === 'ISSUE' && content?.__typename === 'Issue'
        ? (content.id ?? null)
        : null,
  }))
  .describe(
    'A Project item as a personal token sees it. The issue id is null for a draft, a pull request, or an item GitHub redacts because the token can’t see its repository.',
  );

const projectSchema = z
  .object({
    id: z.string().min(1),
    number: z.int().positive(),
    title: z.string().min(1),
    url: z.url(),
    closed: z.boolean(),
    updatedAt: timestampSchema,
    shortDescription: z
      .string()
      .nullish()
      .transform((text) => text ?? null),
    readme: z
      .string()
      .nullish()
      .transform((text) => text ?? null),
    statusUpdates: z.object({
      nodes: z.array(z.object({ targetDate: z.iso.date().nullable() })),
    }),
  })
  .transform(({ statusUpdates, ...project }) => ({
    ...project,
    targetDate: statusUpdates.nodes[0]?.targetDate ?? null,
  }));

const projectsConnectionSchema = z.object({
  projectsV2: z.object({
    pageInfo: z.object({ hasNextPage: z.boolean() }),
    nodes: z.array(projectSchema),
  }),
});

const projectChoicesConnectionSchema = z.object({
  projectsV2: z.object({
    pageInfo: z.object({
      hasNextPage: z.boolean(),
      endCursor: z.string().nullable(),
    }),
    nodes: z.array(
      z.object({
        id: z.string().min(1),
        number: z.int().positive(),
        title: z.string(),
      }),
    ),
  }),
});

export const githubProjectsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  organization: projectsConnectionSchema.nullable(),
});

export const githubUserProjectsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  user: projectsConnectionSchema.nullable(),
});

export const githubProjectChoicesDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  organization: projectChoicesConnectionSchema.nullish(),
  user: projectChoicesConnectionSchema.nullish(),
});

export const githubProjectsByIdDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  nodes: z
    .array(
      z.union([
        z.null(),
        z.strictObject({}).transform(() => null),
        projectSchema,
      ]),
    )
    .describe(
      'In the order asked. An id that is no longer a Project, or one the caller can’t read, is null or an empty object and is left out; any other node must be a Project.',
    )
    .transform((nodes) => nodes.filter((node) => node !== null)),
});

export const githubTicketDetailsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  nodes: z.array(githubTicketDetailSchema.nullable()),
});

export const githubEpicsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  node: z
    .object({
      items: z.object({
        pageInfo: z.object({
          hasNextPage: z.boolean(),
          endCursor: z.string().nullable(),
        }),
        nodes: z.array(githubEpicItemSchema),
      }),
    })
    .nullable(),
});

export const githubUserProjectItemsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  node: z
    .object({
      items: z.object({
        pageInfo: z.object({
          hasNextPage: z.boolean(),
          endCursor: z.string().nullable(),
        }),
        nodes: z.array(githubItemReferenceSchema),
      }),
    })
    .nullable(),
});

export const githubProjectIssuesDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  nodes: z
    .array(epicContentSchema.nullable())
    .describe(
      'In the order asked, each null for an issue the App can’t see, a pull request or anything else.',
    ),
});

export type GithubItemReference = z.infer<typeof githubItemReferenceSchema>;
export type GithubTicketNode = z.infer<typeof githubTicketNodeSchema>;
export type GithubTicketDetail = z.infer<typeof githubTicketDetailSchema>;
export type GithubEpicItem = z.infer<typeof githubEpicItemSchema>;
export type GithubEpicIssue = NonNullable<GithubEpicItem['content']>;
export type GithubProject = NonNullable<
  z.infer<typeof githubProjectsDataSchema>['organization']
>['projectsV2']['nodes'][number];
