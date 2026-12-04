import type { GuestJson } from '#src/__tests__/support/fake-guest-github.ts';

export const storefront = 'acme-widgets/storefront';
export const headSha = 'a'.repeat(40);

/** What GitHub answers for the invented organization `acme-widgets`. */
export class GuestGithubPayloads {
  /** A REST user. `type` is left out when not given, as some GitHub payloads leave it out. */
  static person(login: string, type?: string): GuestJson {
    const person = new Map<string, GuestJson>([
      ['login', login],
      ['avatar_url', `https://avatars.githubusercontent.com/${login}`],
    ]);
    if (type !== undefined) person.set('type', type);
    return Object.fromEntries(person);
  }

  static repository(): GuestJson {
    return {
      node_id: 'R_storefront',
      full_name: storefront,
      html_url: `https://github.com/${storefront}`,
      default_branch: 'main',
      archived: false,
    };
  }

  static searchItem(props: {
    nodeId: string;
    number: number;
    kind: 'pull' | 'issue';
    author: string;
  }): GuestJson {
    const path = props.kind === 'pull' ? 'pull' : 'issues';
    return {
      node_id: props.nodeId,
      number: props.number,
      title: `${props.kind} ${String(props.number)}`,
      html_url: `https://github.com/${storefront}/${path}/${String(props.number)}`,
      repository_url: `https://api.github.com/repos/${storefront}`,
      user: GuestGithubPayloads.person(props.author),
      assignees:
        props.kind === 'issue'
          ? [GuestGithubPayloads.person('ada-example')]
          : [],
      updated_at: '2026-12-01T09:00:00Z',
    };
  }

  static pull(props: {
    nodeId: string;
    number: number;
    author: string;
    authorType?: string;
    mergedAt?: string;
  }): GuestJson {
    return {
      node_id: props.nodeId,
      number: props.number,
      title: `pull ${String(props.number)}`,
      html_url: `https://github.com/${storefront}/pull/${String(props.number)}`,
      state: props.mergedAt === undefined ? 'open' : 'closed',
      merged: props.mergedAt !== undefined,
      merged_at: props.mergedAt ?? null,
      draft: false,
      mergeable: true,
      mergeable_state: 'blocked',
      user: GuestGithubPayloads.person(props.author, props.authorType),
      head: { ref: `feature-${String(props.number)}`, sha: headSha },
      base: { repo: GuestGithubPayloads.repository() },
      additions: 120,
      deletions: 30,
      changed_files: 6,
      requested_reviewers: [GuestGithubPayloads.person('ada-example')],
      requested_teams: [{ slug: 'storefront-reviewers' }],
      created_at: '2026-11-30T09:00:00Z',
      updated_at: '2026-12-01T09:00:00Z',
    };
  }

  /** A release of `storefront`, published at `publishedAt`, or a draft when that is null. */
  static release(props: {
    nodeId: string;
    tag: string;
    createdAt: string;
    publishedAt: string | null;
    prerelease?: boolean;
  }): GuestJson {
    return {
      node_id: props.nodeId,
      name: props.tag === 'v0.0.0' ? '' : `Storefront ${props.tag}`,
      tag_name: props.tag,
      html_url: `https://github.com/${storefront}/releases/tag/${props.tag}`,
      draft: props.publishedAt === null,
      prerelease: props.prerelease ?? false,
      created_at: props.createdAt,
      published_at: props.publishedAt,
      author: GuestGithubPayloads.person('grace-example'),
    };
  }

  /** The bot commented, then approved; a person's review is still pending; a deleted account asked for changes. */
  static reviews(): GuestJson {
    const review = (props: {
      user: string | null;
      state: string;
      submittedAt: string | null;
    }): GuestJson => ({
      user:
        props.user === null
          ? null
          : {
              login: props.user,
              type: props.user.toLowerCase() === 'octo-bot' ? 'Bot' : 'User',
            },
      state: props.state,
      commit_id: headSha,
      submitted_at: props.submittedAt,
    });
    return [
      review({
        user: 'octo-bot',
        state: 'COMMENTED',
        submittedAt: '2026-12-01T10:00:00Z',
      }),
      review({
        user: null,
        state: 'CHANGES_REQUESTED',
        submittedAt: '2026-12-01T10:30:00Z',
      }),
      review({
        user: 'Octo-Bot',
        state: 'APPROVED',
        submittedAt: '2026-12-01T11:00:00Z',
      }),
      review({ user: 'jdoe-reviewer', state: 'PENDING', submittedAt: null }),
    ];
  }

  /** A build that failed, a lint that passed and a preview still running. */
  static checkRuns(): GuestJson {
    const base = { app: { slug: 'github-actions' }, html_url: null };
    return {
      check_runs: [
        {
          ...base,
          name: 'build',
          status: 'completed',
          conclusion: 'failure',
          html_url: `https://github.com/${storefront}/runs/1`,
          output: { summary: 'Compile failed' },
        },
        {
          ...base,
          name: 'lint',
          status: 'completed',
          conclusion: 'success',
          output: { summary: null },
        },
        {
          name: 'deploy-preview',
          status: 'in_progress',
          conclusion: null,
          html_url: null,
          app: null,
          output: null,
        },
      ],
    };
  }

  static commitStatus(): GuestJson {
    return {
      statuses: [
        {
          context: 'ci/legacy',
          state: 'success',
          target_url: null,
          description: null,
        },
      ],
    };
  }

  /** Run 41 of `ci` failed after run 40 passed. */
  static workflowRuns(): GuestJson {
    const run = (number: number, conclusion: string): GuestJson => ({
      node_id: `WFR_ci_${String(number)}`,
      workflow_id: 1,
      name: 'ci',
      run_number: number,
      head_branch: 'feature-12',
      head_sha: headSha,
      event: 'pull_request',
      conclusion,
      html_url: `https://github.com/${storefront}/actions/runs/${String(number)}`,
      updated_at: '2026-12-01T09:05:00Z',
    });
    return { workflow_runs: [run(41, 'failure'), run(40, 'success')] };
  }
}
