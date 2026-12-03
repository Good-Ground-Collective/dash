import type {
  GithubBody,
  GithubJson,
} from '#src/__tests__/support/fake-github.ts';

const createdAt = '2026-11-20T08:00:00Z';
const updatedAt = '2026-11-26T11:00:00Z';

/** GraphQL nodes as GitHub returns them for the activity feed's queries. */
export class ActivityNodes {
  /** Where GitHub serves a login's photo at the size the feed asks for. */
  static avatarUrl(login: string): string {
    return `https://avatars.githubusercontent.com/${login}?s=40`;
  }

  static repositoryNode(props: {
    fullName: string;
    archived?: boolean;
  }): GithubBody {
    return {
      id: `R_${props.fullName}`,
      nameWithOwner: props.fullName,
      url: `https://github.com/${props.fullName}`,
      isArchived: props.archived ?? false,
      defaultBranchRef: { name: 'main' },
    };
  }

  static failedSuite(props: {
    id: string;
    name: string;
    conclusion?: string;
  }): GithubBody {
    return {
      conclusion: props.conclusion ?? 'FAILURE',
      workflowRun: {
        id: props.id,
        runNumber: 7,
        url: `https://github.com/acme/app/actions/runs/${props.id}`,
        event: 'push',
        updatedAt,
        workflow: { name: props.name },
      },
    };
  }

  static pullRequestNode(props: {
    number: number;
    author?: string;
    fullName?: string;
    suites?: GithubJson[];
    mergedAt?: string;
    contexts?: GithubJson[];
    mergeStateStatus?: string | null;
    closes?: { fullName: string; number: number }[];
    latestReviews?: GithubJson[];
  }): GithubBody {
    const fullName = props.fullName ?? 'acme/app';
    return {
      id: `PR_${fullName}_${props.number}`,
      number: props.number,
      title: `Change ${props.number}`,
      url: `https://github.com/${fullName}/pull/${props.number}`,
      state: props.mergedAt === undefined ? 'OPEN' : 'MERGED',
      isDraft: false,
      mergeable: 'MERGEABLE',
      mergeStateStatus:
        props.mergeStateStatus === undefined ? 'CLEAN' : props.mergeStateStatus,
      reviewDecision: 'REVIEW_REQUIRED',
      additions: 120,
      deletions: 30,
      changedFiles: 6,
      latestReviews: { nodes: props.latestReviews ?? [] },
      mergedAt: props.mergedAt ?? null,
      closingIssuesReferences: {
        nodes: (props.closes ?? []).map((issue) => ({
          number: issue.number,
          repository: { nameWithOwner: issue.fullName },
        })),
      },
      createdAt,
      updatedAt,
      headRefName: `feature-${props.number}`,
      headRefOid: `sha${props.number}`,
      author: {
        login: props.author ?? 'grace',
        avatarUrl: ActivityNodes.avatarUrl(props.author ?? 'grace'),
      },
      repository: ActivityNodes.repositoryNode({ fullName }),
      reviewRequests: {
        nodes: [
          { requestedReviewer: { __typename: 'User', login: 'octocat' } },
          { requestedReviewer: { __typename: 'Team', slug: 'platform' } },
          { requestedReviewer: null },
        ],
      },
      commits: ActivityNodes.commitsNode(props),
    };
  }

  static reviewNode(props: {
    author: string | null;
    authorType?: 'Bot' | 'User';
    state: string;
    submittedAt?: string | null;
    commitOid?: string | null;
  }): GithubBody {
    return {
      author:
        props.author === null
          ? null
          : { __typename: props.authorType ?? 'User', login: props.author },
      state: props.state,
      submittedAt:
        props.submittedAt === undefined ? updatedAt : props.submittedAt,
      commit:
        props.commitOid === null ? null : { oid: props.commitOid ?? 'sha1' },
    };
  }

  static commitsNode(props: {
    suites?: GithubJson[];
    contexts?: GithubJson[];
  }): GithubBody {
    return {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              state: 'FAILURE',
              contexts: {
                checkRunCountsByState: [
                  { state: 'SUCCESS', count: 3 },
                  { state: 'SKIPPED', count: 1 },
                  { state: 'FAILURE', count: 1 },
                  { state: 'IN_PROGRESS', count: 2 },
                ],
                statusContextCountsByState: [{ state: 'ERROR', count: 1 }],
                nodes: props.contexts ?? null,
              },
            },
            checkSuites: { nodes: props.suites ?? [] },
          },
        },
      ],
    };
  }

  static issueNode(props: { number: number }): GithubBody {
    return {
      id: `I_${props.number}`,
      number: props.number,
      title: `Bug ${props.number}`,
      url: `https://github.com/acme/app/issues/${props.number}`,
      updatedAt,
      author: null,
      repository: ActivityNodes.repositoryNode({ fullName: 'acme/app' }),
      assignees: { nodes: [{ login: 'octocat' }, { login: 'grace' }] },
    };
  }

  static page(props: { nodes: GithubJson[]; next?: string }): GithubBody {
    return {
      pageInfo: {
        hasNextPage: props.next !== undefined,
        endCursor: props.next ?? null,
      },
      nodes: props.nodes,
    };
  }

  static releaseNode(props: {
    id: string;
    publishedAt: string | null;
    createdAt?: string;
    name?: string | null;
    draft?: boolean;
    fullName?: string;
  }): GithubBody {
    return {
      id: props.id,
      name: props.name ?? null,
      tagName: `v-${props.id}`,
      url: `https://github.com/${props.fullName ?? 'acme/app'}/releases/tag/v-${props.id}`,
      isDraft: props.draft ?? false,
      isPrerelease: false,
      createdAt: props.createdAt ?? props.publishedAt ?? '2026-11-27T00:00:00Z',
      publishedAt: props.publishedAt,
      author: {
        login: 'grace',
        avatarUrl: ActivityNodes.avatarUrl('grace'),
      },
    };
  }

  static checkRunNode(props: {
    name: string;
    status?: string;
    conclusion?: string | null;
    app?: string | null;
    workflowRunId?: number | null;
    jobId?: number | null;
    detailsUrl?: string;
  }): GithubBody {
    return {
      __typename: 'CheckRun',
      name: props.name,
      status: props.status ?? 'COMPLETED',
      conclusion: props.conclusion === undefined ? 'SUCCESS' : props.conclusion,
      detailsUrl:
        props.detailsUrl ?? `https://github.com/acme/app/runs/${props.name}`,
      completedAt: updatedAt,
      databaseId: props.jobId ?? null,
      checkSuite: {
        app:
          props.app === null ? null : { slug: props.app ?? 'github-actions' },
        workflowRun:
          props.workflowRunId === undefined || props.workflowRunId === null
            ? null
            : { databaseId: props.workflowRunId },
      },
    };
  }

  static statusContextNode(props: {
    context: string;
    state?: string;
    targetUrl?: string | null;
  }): GithubBody {
    return {
      __typename: 'StatusContext',
      context: props.context,
      state: props.state ?? 'SUCCESS',
      targetUrl:
        props.targetUrl === undefined
          ? `https://ci.example.com/${props.context}`
          : props.targetUrl,
      description: null,
    };
  }

  static defaultBranchNode(props: {
    fullName: string;
    suites?: GithubJson[];
    rollup?: {
      state: string;
      contexts: GithubJson[];
      totalCount?: number;
    } | null;
  }): GithubBody {
    return {
      ...ActivityNodes.repositoryNode(props),
      defaultBranchRef: {
        name: 'main',
        target: {
          oid: `head-${props.fullName}`,
          statusCheckRollup:
            props.rollup === undefined || props.rollup === null
              ? null
              : {
                  state: props.rollup.state,
                  contexts: {
                    totalCount:
                      props.rollup.totalCount ?? props.rollup.contexts.length,
                    nodes: props.rollup.contexts,
                  },
                },
          checkSuites: { nodes: props.suites ?? [] },
        },
      },
    };
  }

  static releasesNode(props: {
    fullName: string;
    releases?: GithubJson[];
  }): GithubBody {
    return {
      id: `R_${props.fullName}`,
      releases: { nodes: props.releases ?? [] },
    };
  }
}
