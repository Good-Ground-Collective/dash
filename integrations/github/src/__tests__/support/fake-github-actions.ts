import { request } from '@octokit/request';

import { appConfig } from '#src/__tests__/support/fake-github.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubCheckJobLogs } from '#src/services/github-check-job-logs/github-check-job-logs.ts';

const jobPath = '/repos/acme/app/actions/jobs/11';
const runPath = '/repos/acme/app/actions/runs/9';

/** One failed job of run 9 on `acme/app`: install, then a test step that failed at 10:00:07, then a step that never ran. */
export const failedJob = {
  id: 11,
  run_id: 9,
  name: 'build',
  html_url: 'https://github.com/acme/app/actions/runs/9/job/11',
  head_sha: 'c0ffee2',
  conclusion: 'failure',
  started_at: '2026-11-26T10:00:00Z',
  steps: [
    {
      number: 1,
      name: 'Install',
      conclusion: 'success',
      started_at: '2026-11-26T10:00:01Z',
      completed_at: '2026-11-26T10:00:04Z',
    },
    {
      number: 2,
      name: 'Test',
      conclusion: 'failure',
      started_at: '2026-11-26T10:00:04Z',
      completed_at: '2026-11-26T10:00:07Z',
    },
    {
      number: 3,
      name: 'Deploy',
      conclusion: 'skipped',
      started_at: null,
      completed_at: null,
    },
  ],
};

const run = {
  run_number: 41,
  html_url: 'https://github.com/acme/app/actions/runs/9',
  head_branch: 'main',
  head_commit: { message: 'Fix the login redirect' },
};

interface RecordedActionsCall {
  method: string;
  path: string;
  authorization: string | null;
  apiVersion: string | null;
}

/** Stands in for api.github.com's Actions endpoints behind an injected `@octokit/request`. Each route answers 200 unless given a status. */
export class FakeGithubActions {
  readonly calls: RecordedActionsCall[] = [];
  readonly statuses = new Map<
    string,
    { status: number; headers: Record<string, string> }
  >();
  log: string | ArrayBuffer = '';
  jobLog: string | ArrayBuffer = '';
  job: Omit<typeof failedJob, 'conclusion'> & { conclusion: string | null } =
    failedJob;

  /** Makes the reads of a route answer with `status` and `headers`: the `job`, its `run`, the failing step's `log`, or the `jobLog` of the whole job. */
  answerWith(props: {
    route: 'job' | 'run' | 'log' | 'jobLog';
    status: number;
    headers?: Record<string, string>;
  }): this {
    this.statuses.set(props.route, {
      status: props.status,
      headers: props.headers ?? {},
    });
    return this;
  }

  logs(): GithubCheckJobLogs {
    return new GithubCheckJobLogs({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: this.request(),
    });
  }

  request(): GithubRequest {
    return request.defaults({
      headers: { 'user-agent': 'dash-test' },
      request: {
        fetch: async (input: string | URL, init: RequestInit) =>
          this.answer({ url: new URL(input), init }),
      },
    });
  }

  private answer(props: { url: URL; init: RequestInit }): Response {
    const { url, init } = props;
    this.calls.push({
      method: init.method ?? 'GET',
      path: url.pathname,
      authorization: new Headers(init.headers).get('authorization'),
      apiVersion: new Headers(init.headers).get('x-github-api-version'),
    });

    if (url.pathname.endsWith('/access_tokens')) {
      return Response.json(
        {
          token: 'ghs_installation',
          expires_at: '2099-01-01T00:00:00Z',
          permissions: { actions: 'read' },
          repository_selection: 'selected',
        },
        { status: 201 },
      );
    }
    if (url.pathname === jobPath) {
      return this.reply('job', () => Response.json(this.job));
    }
    if (url.pathname === runPath) {
      return this.reply('run', () => Response.json(run));
    }
    if (url.pathname === `${jobPath}/steps/2/logs`) {
      return this.reply(
        'log',
        () =>
          new Response(this.log, {
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          }),
      );
    }
    if (url.pathname === `${jobPath}/logs`) {
      return this.reply(
        'jobLog',
        () =>
          new Response(this.jobLog, {
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          }),
      );
    }
    return Response.json({ message: 'Not Found' }, { status: 404 });
  }

  private reply(route: string, ok: () => Response): Response {
    const refusal = this.statuses.get(route);
    return refusal === undefined
      ? ok()
      : Response.json(
          { message: `refused ${route}` },
          { status: refusal.status, headers: refusal.headers },
        );
  }
}
