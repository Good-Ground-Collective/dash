import type {
  GuestActivityQuery,
  GuestDefaultBranchWatch,
} from '@dash/integrations-core';

import {
  FakeGuestGithub,
  type GuestJson,
} from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestActivityFeed } from '#src/services/github-guest/github-guest-activity-feed.ts';
import { connectionId } from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';

export const organization = 'acme-widgets';

/** How a repository of `acme-widgets` stands on its default branch. */
export interface RepositoryStanding {
  name: string;
  checkRuns?: { name: string; conclusion: string }[];
  checkRunsTotal?: number;
  statuses?: { context: string; state: string }[];
  statusesTotal?: number;
  combinedStatus?: string;
  workflowRuns?: {
    name: string;
    number: number;
    conclusion: string | null;
    workflowId?: number;
  }[];
  refusedChecks?: boolean;
  refusedCheckRuns?: boolean;
  refusedStatuses?: boolean;
  archived?: boolean;
  transferredTo?: string;
}

const refusal = {
  status: 403,
  body: { message: 'Resource not accessible by personal access token' },
};

/** The default branches of an invented organization, answered by a fake GitHub that remembers every call. */
export class AcmeWidgetsDefaultBranches {
  readonly github = new FakeGuestGithub();
  readonly feed = new GithubGuestActivityFeed({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
  });
  private readonly standings: RepositoryStanding[];

  constructor(standings: RepositoryStanding[]) {
    this.standings = standings;
    this.github
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'ada-example' }, headers: { etag: '"user"' } },
      })
      .on({
        method: 'GET',
        path: '/search/issues',
        reply: { body: { total_count: 0, items: [] } },
      })
      .on({
        method: 'GET',
        path: `/orgs/${organization}/repos`,
        reply: (call) => this.listPage(call.query.get('page')),
      });
    for (const standing of standings) {
      this.withStanding(standing);
    }
  }

  readUnwatched() {
    return this.feed.read(AcmeWidgetsDefaultBranches.query());
  }

  read(watch: Partial<GuestDefaultBranchWatch>) {
    return this.feed.read({
      ...AcmeWidgetsDefaultBranches.query(),
      defaultBranches: {
        covers: null,
        watched: [],
        failing: [],
        ...watch,
      },
    });
  }

  callsUnder(name: string) {
    return this.github.calls.filter(({ path }) =>
      path.startsWith(`/repos/${organization}/${name}`),
    );
  }

  private listPage(page: string | null) {
    const pageSize = 100;
    const pageNumber = Number(page ?? 1);
    const slice = this.standings.slice(
      (pageNumber - 1) * pageSize,
      pageNumber * pageSize,
    );
    const next = `<https://api.github.com/orgs/${organization}/repos?page=${String(pageNumber + 1)}>; rel="next"`;
    const etag = `"repos-${String(pageNumber)}"`;
    return {
      body: slice.map((standing) =>
        AcmeWidgetsDefaultBranches.repository(standing),
      ),
      headers:
        this.standings.length > pageNumber * pageSize
          ? { etag, link: next }
          : { etag },
    };
  }

  private withStanding(standing: RepositoryStanding): void {
    const api = `/repos/${organization}/${standing.name}`;
    const head = AcmeWidgetsDefaultBranches.headOf(standing.name);
    this.github
      .on({
        method: 'GET',
        path: api,
        reply: {
          body: AcmeWidgetsDefaultBranches.repository(standing),
          headers: { etag: `"repo-${standing.name}"` },
        },
      })
      .on({
        method: 'GET',
        path: `${api}/branches/main`,
        reply: {
          body: { commit: { sha: head } },
          headers: { etag: `"branch-${standing.name}"` },
        },
      });
    this.withChecks({ standing, path: `${api}/commits/${head}` });
    this.github.on({
      method: 'GET',
      path: `${api}/actions/runs`,
      reply: {
        body: AcmeWidgetsDefaultBranches.workflowRuns({ standing, head }),
        headers: { etag: `"workflows-${standing.name}"` },
      },
    });
  }

  private withChecks(props: { standing: RepositoryStanding; path: string }) {
    const { standing } = props;
    const refused = standing.refusedChecks === true;
    this.github
      .on({
        method: 'GET',
        path: `${props.path}/check-runs`,
        reply:
          refused || standing.refusedCheckRuns === true
            ? refusal
            : {
                body: AcmeWidgetsDefaultBranches.checkRuns(standing),
                headers: { etag: `"runs-${standing.name}"` },
              },
      })
      .on({
        method: 'GET',
        path: `${props.path}/status`,
        reply:
          refused || standing.refusedStatuses === true
            ? refusal
            : {
                body: AcmeWidgetsDefaultBranches.commitStatus(standing),
                headers: { etag: `"status-${standing.name}"` },
              },
      });
  }

  /** Two storefront repositories, one failing, and a warehouse no rule of the storefront covers. */
  static standings(): RepositoryStanding[] {
    return [
      {
        name: 'storefront',
        checkRuns: [
          { name: 'build', conclusion: 'failure' },
          { name: 'lint', conclusion: 'success' },
        ],
        workflowRuns: [
          { name: 'ci', number: 41, conclusion: 'failure' },
          { name: 'ci', number: 40, conclusion: 'success' },
          { name: 'deploy', number: 9, conclusion: 'success', workflowId: 2 },
        ],
      },
      {
        name: 'storefront-admin',
        checkRuns: [{ name: 'build', conclusion: 'success' }],
        workflowRuns: [{ name: 'ci', number: 5, conclusion: 'success' }],
      },
      { name: 'warehouse' },
    ];
  }

  static coversStorefront(repository: string): boolean {
    return repository.startsWith(`${organization}/storefront`);
  }

  static named(prefix: string, count: number): RepositoryStanding[] {
    return Array.from({ length: count }, (_, index) => ({
      name: `${prefix}-${String(index).padStart(2, '0')}`,
    }));
  }

  static headOf(name: string): string {
    return `${name}-head`.padEnd(40, '0');
  }

  private static query(): GuestActivityQuery {
    return {
      connectionId,
      organization,
      token: 'github_pat_acme_widgets_fake',
    };
  }

  private static checkRuns(standing: RepositoryStanding): GuestJson {
    const runs = standing.checkRuns ?? [];
    return {
      total_count: standing.checkRunsTotal ?? runs.length,
      check_runs: runs.map((run) => ({
        name: run.name,
        status: 'completed',
        conclusion: run.conclusion,
        html_url: `https://github.com/${organization}/${standing.name}/runs/1`,
        app: { slug: 'github-actions' },
        output: { summary: null },
      })),
    };
  }

  private static commitStatus(standing: RepositoryStanding): GuestJson {
    const statuses = standing.statuses ?? [];
    return {
      state: standing.combinedStatus ?? 'success',
      total_count: standing.statusesTotal ?? statuses.length,
      statuses: statuses.map((status) => ({
        context: status.context,
        state: status.state,
        target_url: null,
        description: null,
      })),
    };
  }

  private static workflowRuns(props: {
    standing: RepositoryStanding;
    head: string;
  }): GuestJson {
    const { standing } = props;
    return {
      workflow_runs: (standing.workflowRuns ?? []).map((run) => ({
        node_id: `WFR_${standing.name}_${run.name}_${String(run.number)}`,
        workflow_id: run.workflowId ?? 1,
        name: run.name,
        run_number: run.number,
        head_branch: 'main',
        head_sha: props.head,
        event: 'push',
        conclusion: run.conclusion,
        html_url: `https://github.com/${organization}/${standing.name}/actions/runs/${String(run.number)}`,
        updated_at: '2026-12-01T09:05:00Z',
      })),
    };
  }

  private static repository(standing: RepositoryStanding): GuestJson {
    const fullName =
      standing.transferredTo ?? `${organization}/${standing.name}`;
    return {
      node_id: `R_${standing.name}`,
      full_name: fullName,
      html_url: `https://github.com/${fullName}`,
      default_branch: 'main',
      archived: standing.archived ?? false,
    };
  }
}
