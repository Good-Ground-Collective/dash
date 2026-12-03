import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsGithub,
  apiRepo,
} from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';
import { headSha } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

const refused = {
  status: 403,
  body: { message: 'Resource not accessible by personal access token' },
};

describe('Guest checks the provider refuses', () => {
  it('says the checks are unreadable, not none, when GitHub refuses the token the check runs and the statuses', async () => {
    const acme = new AcmeWidgetsGithub();
    for (const path of [
      `${apiRepo}/commits/${headSha}/check-runs`,
      `${apiRepo}/commits/${headSha}/status`,
      `${apiRepo}/actions/runs`,
    ]) {
      acme.github.on({ method: 'GET', path, reply: refused });
    }

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: true,
    });
    expect(activity.reviewRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: true,
    });
    expect(activity.failedRuns).toEqual([]);
  });

  it('does not take the statuses GitHub does show for the whole picture when it refuses the check runs', async () => {
    const acme = new AcmeWidgetsGithub();
    acme.github.on({
      method: 'GET',
      path: `${apiRepo}/commits/${headSha}/check-runs`,
      reply: refused,
    });

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: true,
    });
  });

  it('says the checks are unreadable when the check runs are a 404 but the commit statuses read, since the commit exists', async () => {
    const acme = new AcmeWidgetsGithub();
    acme.github
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/check-runs`,
        reply: { status: 404, body: { message: 'Not Found' } },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/status`,
        reply: { body: { statuses: [] } },
      });

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: true,
    });
  });
});

describe('Guest checks the provider has none of', () => {
  it('shows a head commit GitHub no longer has as having no checks, which is not a refusal', async () => {
    const acme = new AcmeWidgetsGithub();
    for (const path of [
      `${apiRepo}/commits/${headSha}/check-runs`,
      `${apiRepo}/commits/${headSha}/status`,
    ]) {
      acme.github.on({
        method: 'GET',
        path,
        reply: { status: 404, body: { message: 'No commit found' } },
      });
    }

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: false,
    });
  });

  it('shows a readable head with no checks as having none', async () => {
    const acme = new AcmeWidgetsGithub();
    acme.github
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/check-runs`,
        reply: { body: { total_count: 0, check_runs: [] } },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/status`,
        reply: { body: { statuses: [] } },
      });

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]).toMatchObject({
      checks: null,
      checksUnreadable: false,
    });
  });
});
