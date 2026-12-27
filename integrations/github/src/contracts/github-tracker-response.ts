import { z } from 'zod';

import { githubEpicAssigneesSchema } from '#src/contracts/github-epic-assignees.ts';
import { githubPriorityNameSchema } from '#src/contracts/github-ticket-fields/github-priority-name-schema.ts';
import { githubStatusLabelsSchema } from '#src/contracts/github-ticket-fields/github-status-labels-schema.ts';
import {
  githubSelectedNameSchema,
  githubTicketProjectItemsSchema,
} from '#src/contracts/github-ticket-fields/github-project-item-schemas.ts';
import { githubRateLimitSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';
import {
  GithubSandboxMark,
  githubSandboxMarkSchema,
} from '#src/contracts/github-sandbox-mark/github-sandbox-mark.ts';

const timestampSchema = z.iso.datetime({ offset: true });

const labelsSchema = z
  .object({ nodes: z.array(z.object({ name: z.string() })) })
  .transform(({ nodes }) => {
    const names = nodes.map(({ name }) => name);
    const ranked = names
      .map((name) => githubPriorityNameSchema.parse(name))
      .filter((priority) => priority !== null)
      .toSorted();
    return {
      names,
      epic: names.some((name) => name.toLowerCase() === 'epic'),
      priority: ranked[0] ?? null,
      statusLabels: githubStatusLabelsSchema.parse(names),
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
  repository: z
    .object({ owner: z.object({ login: z.string().min(1) }) })
    .nullish()
    .describe(
      'The repository the issue is in, whose owner may differ from the Project’s.',
    ),
});

const noLabels = {
  names: [],
  epic: false,
  priority: null,
  statusLabels: [],
};

/** What a sub-issue shows when the details query has no answer for it. */
export const githubNoTicketDetail = {
  labels: noLabels,
  projectItems: [],
  assignees: [],
  comments: { nodes: [] },
  closedByPullRequestsReferences: null,
  blockedBy: [],
  sandbox: null,
};

export const githubTicketNodeSchema = issueSchema;

const ticketDetailFieldsSchema = z.object({
  id: z.string().min(1),
  body: githubSandboxMarkSchema,
  labels: labelsSchema.nullable().transform((labels) => labels ?? noLabels),
  projectItems: githubTicketProjectItemsSchema,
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
  blockedBy: z
    .object({
      nodes: z.array(z.object({ id: z.string().min(1) }).nullable()),
    })
    .nullish()
    .transform((blockers) =>
      (blockers?.nodes ?? []).flatMap((node) =>
        node === null ? [] : [node.id],
      ),
    )
    .describe(
      'The ids of the issues that block the ticket; GitHub reads at most the first 20 blockers. One the installation can’t read is left out.',
    ),
});

/** What the second query adds to a sub-issue: the connections GitHub prices once per parent, and the mark in its body. */
export const githubTicketDetailSchema = ticketDetailFieldsSchema.transform(
  ({ body, ...detail }) => ({ ...detail, sandbox: body }),
);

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
    return { ...issue, sandbox: GithubSandboxMark.of(issue.body) };
  });

const itemPrioritySchema = z
  .object({ name: z.string().nullish() })
  .nullable()
  .transform((value) =>
    value?.name === undefined || value.name === null
      ? null
      : githubPriorityNameSchema.parse(value.name),
  );

const itemTargetDateSchema = z
  .object({ date: z.iso.date().nullish() })
  .nullable()
  .transform((value) => value?.date ?? null);

export const githubEpicItemSchema = z.object({
  priority: itemPrioritySchema,
  status: githubSelectedNameSchema.describe(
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
    status: githubSelectedNameSchema,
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

const projectOwnerPattern = /\/(?:orgs|users)\/(?<login>[^/]+)\/projects\//u;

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
    sandbox: GithubSandboxMark.of(project.readme),
    ownerLogin:
      projectOwnerPattern.exec(project.url)?.groups?.['login'] ?? null,
    targetDate: statusUpdates.nodes[0]?.targetDate ?? null,
  }));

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
export type GithubProject = z.infer<typeof projectSchema>;
