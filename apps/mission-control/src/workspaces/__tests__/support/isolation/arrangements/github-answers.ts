import type { JsonBody } from '#src/workspaces/__tests__/support/isolation/json-body.ts';
import type { JsonObject } from '#src/workspaces/__tests__/support/isolation/json-object.ts';
import type { OutsideAnswer } from '#src/workspaces/__tests__/support/isolation/outside-answer.ts';

const rateLimit = {
  cost: 1,
  remaining: 4000,
  resetAt: '2099-01-01T00:00:00Z',
};

/** The answers of GitHub that one or two bodies are enough for. */
export class GithubAnswers {
  static installationToken(): OutsideAnswer {
    return {
      url: /\/access_tokens$/,
      status: 201,
      body: {
        token: 'installation-token',
        expires_at: '2099-01-01T00:00:00Z',
        permissions: {},
        repository_selection: 'all',
      },
    };
  }

  static graphql(data: JsonObject): OutsideAnswer {
    return { url: /\/graphql$/, body: { data: { rateLimit, ...data } } };
  }

  static user(login: string, scopes: string): OutsideAnswer {
    return {
      url: /api\.github\.com\/user$/,
      body: { login, id: 7 },
      headers: { 'x-oauth-scopes': scopes },
    };
  }

  static at(url: RegExp, body: JsonBody): OutsideAnswer {
    return { url, body };
  }
}
