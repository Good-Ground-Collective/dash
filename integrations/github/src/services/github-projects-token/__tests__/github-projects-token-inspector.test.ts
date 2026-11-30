import { ProjectsTokenRejectedError } from '@dash/integrations-core';
import { request } from '@octokit/request';
import { describe, expect, it } from 'vitest';

import { GithubProjectsTokenInspector } from '#src/services/github-projects-token/github-projects-token-inspector.ts';

/** GitHub's `GET /user`, answering `scopes` in `X-OAuth-Scopes` the way a classic token gets it, or no header at all when `scopes` is null. */
class AnsweringGithub {
  readonly authorizations: string[] = [];
  readonly inspector: GithubProjectsTokenInspector;

  constructor(props: { scopes: string | null; status?: number }) {
    const status = props.status ?? 200;
    this.inspector = new GithubProjectsTokenInspector({
      request: request.defaults({
        headers: { 'user-agent': 'dash-test' },
        request: {
          fetch: async (_input: string | URL, init: RequestInit) => {
            this.authorizations.push(
              new Headers(init.headers).get('authorization') ?? '',
            );
            return Response.json(
              status === 200
                ? { login: 'ada' }
                : { message: 'Bad credentials' },
              {
                status,
                headers:
                  props.scopes === null
                    ? {}
                    : { 'x-oauth-scopes': props.scopes },
              },
            );
          },
        },
      }),
    });
  }
}

describe('GithubProjectsTokenInspector classic tokens', () => {
  it('reports a read:project-only token as reading Projects with nothing broader', async () => {
    const github = new AnsweringGithub({ scopes: 'read:project' });

    expect(await github.inspector.inspect({ token: 'ghp_fake' })).toEqual({
      login: 'ada',
      kind: 'classic',
      scopes: ['read:project'],
      readScope: 'read:project',
      readsProjects: true,
      broaderScopes: [],
    });
    expect(github.authorizations).toEqual(['token ghp_fake']);
  });

  it('lists the scopes beyond read:project as broader', async () => {
    const github = new AnsweringGithub({
      scopes: 'repo, read:project, read:org',
    });

    expect(await github.inspector.inspect({ token: 'ghp_fake' })).toMatchObject(
      { readsProjects: true, broaderScopes: ['repo', 'read:org'] },
    );
  });

  it('counts the project scope as reading Projects, and as broader', async () => {
    const github = new AnsweringGithub({ scopes: 'project' });

    expect(await github.inspector.inspect({ token: 'ghp_fake' })).toMatchObject(
      { readsProjects: true, broaderScopes: ['project'] },
    );
  });

  it('reports a token with no Projects scope as unable to read them', async () => {
    const github = new AnsweringGithub({ scopes: 'repo' });

    expect(await github.inspector.inspect({ token: 'ghp_fake' })).toMatchObject(
      { kind: 'classic', readsProjects: false },
    );
  });

  it('reports a token with an empty scopes header as classic with no scopes', async () => {
    const github = new AnsweringGithub({ scopes: '' });

    expect(await github.inspector.inspect({ token: 'ghp_fake' })).toMatchObject(
      { kind: 'classic', scopes: [], readsProjects: false },
    );
  });
});

describe('GithubProjectsTokenInspector other tokens', () => {
  it.each([{ token: 'github_pat_fake' }, { token: 'ghp_fake' }])(
    'reports $token without a scopes header as fine-grained',
    async ({ token }) => {
      const github = new AnsweringGithub({ scopes: null });

      expect(await github.inspector.inspect({ token })).toEqual({
        login: 'ada',
        kind: 'fine-grained',
        scopes: [],
        readScope: 'read:project',
        readsProjects: false,
        broaderScopes: [],
      });
    },
  );

  it('rejects with ProjectsTokenRejectedError when GitHub answers 401', async () => {
    const github = new AnsweringGithub({ scopes: null, status: 401 });

    await expect(
      github.inspector.inspect({ token: 'ghp_fake' }),
    ).rejects.toThrow(ProjectsTokenRejectedError);
  });
});
