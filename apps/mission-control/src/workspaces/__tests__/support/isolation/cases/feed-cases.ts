import { FeedArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/feed-arrangements.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

const headSha = 'a'.repeat(40);
const github = '/integrations/github';
const watched = `${github}/watched-checks`;

/** The GitHub feed, mentions, review picks, briefings and what reports on them. */
export class FeedCases {
  /** The lists whose rows carry the names of what their workspace holds. */
  private static readonly NAMES_ITS_WORKSPACE: ReadonlySet<string> = new Set([
    '/integrations/github/feed',
    '/mentions/filtered',
  ]);

  static reads(): RouteCase[] {
    return [
      ...FeedCases.lists(),
      {
        route: 'GET /integrations/github/pulls/:id',
        arrange: (stage) => FeedArrangements.pullDetails(stage),
        call: (t) => ({ url: FeedCases.pull(t) }),
      },
      {
        route: 'GET /integrations/github/pulls/:id/review-state',
        call: (t) => ({ url: `${FeedCases.pull(t)}/review-state` }),
      },
      {
        route: 'GET /integrations/github/check-jobs/:jobId',
        arrange: (stage) => FeedArrangements.checkJob(stage),
        call: (t) => ({
          url: `${github}/check-jobs/${t.tag === 'a' ? 111 : 222}`,
        }),
      },
      {
        route: 'GET /review-picks/:pullId',
        call: (t) => ({ url: `/review-picks/PR_${t.marker}` }),
      },
      {
        route: 'GET /review-picks/:pullId',
        refusal: {
          status: [200],
          because: 'the caller’s workspace holds a pull request of that id too',
        },
        call: () => ({ url: '/review-picks/PR_shared' }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [...FeedCases.feed(), ...FeedCases.others()];
  }

  private static lists(): RouteCase[] {
    return [
      '/integrations/github/feed',
      '/integrations/github/watched-checks',
      '/mentions/filtered',
      '/mentions/classification',
      '/review-picks/budget',
      '/summaries/settings',
      '/briefings',
      '/onboarding/checklist',
      '/needs-you/diagnostics',
    ].map((url) => {
      const listed: RouteCase = {
        route: `GET ${url}`,
        list: true,
        call: () => ({ url }),
      };
      if (url === '/integrations/github/watched-checks') {
        listed.ownEmpty =
          'it lists the person’s own rules, which name no workspace, and Cy has none';
      } else if (!FeedCases.NAMES_ITS_WORKSPACE.has(url)) {
        listed.ownEmpty = 'it reports counts and states rather than names';
      }
      return listed;
    });
  }

  private static feed(): RouteCase[] {
    return [...FeedCases.pulls(), ...FeedCases.checks()];
  }

  private static pulls(): RouteCase[] {
    return [
      {
        route: 'POST /integrations/github/pulls/:id/reviews',
        arrange: (stage) => FeedArrangements.postedReview(stage),
        call: (t) => ({
          url: `${FeedCases.pull(t)}/reviews`,
          payload: {
            event: 'COMMENT',
            body: 'ok',
            commitId: headSha,
            idempotencyKey: t.id(62),
          },
        }),
      },
      {
        route: 'PUT /integrations/github/review-requests/:pullRequestId/snooze',
        call: (t) => ({
          url: FeedCases.snooze(t),
          payload: { headSha, until: '2030-01-01T00:00:00Z' },
        }),
      },
      {
        route:
          'DELETE /integrations/github/review-requests/:pullRequestId/snooze',
        call: (t) => ({ url: FeedCases.snooze(t) }),
      },
    ];
  }

  private static checks(): RouteCase[] {
    return [
      {
        route: 'POST /integrations/github/watched-checks/rules',
        refusal: {
          status: [201, 200],
          because: 'a rule belongs to the person, and names text they typed',
        },
        call: () => ({
          url: `${watched}/rules`,
          payload: { repository: 'someone/store', pattern: 'ci*' },
        }),
      },
      {
        route: 'DELETE /integrations/github/watched-checks/rules/:id',
        call: (t) => ({ url: `${watched}/rules/${t.id(63)}` }),
      },
      {
        route: 'PUT /integrations/github/watched-checks/overrides',
        refusal: {
          status: [204, 200],
          because:
            'an override belongs to the person, and names text they typed',
        },
        call: () => ({
          url: `${watched}/overrides`,
          payload: {
            repository: 'someone/store',
            checkName: 'ci',
            mode: 'ignore',
          },
        }),
      },
      {
        route: 'DELETE /integrations/github/watched-checks/overrides',
        refusal: {
          status: [204, 200],
          because: 'it deletes only the caller’s own override',
        },
        call: (t) => ({
          url: `${watched}/overrides?repository=${t.marker}-org/store&checkName=ci`,
        }),
      },
    ];
  }

  private static others(): RouteCase[] {
    return [
      {
        route: 'POST /mentions/dismiss',
        controlByCy: true,
        call: (t) => ({
          url: '/mentions/dismiss',
          payload: { provider: 'github', externalId: `IC-${t.id(26)}` },
        }),
      },
      {
        route: 'PUT /mentions/:id/override',
        controlByCy: true,
        call: (t) => ({
          url: `/mentions/${t.id(26)}/override`,
          payload: { decision: 'show' },
        }),
      },
      {
        route: 'POST /mentions/dismiss',
        call: (t) => ({
          url: '/mentions/dismiss',
          payload: { provider: 'github', externalId: `IC-${t.id(22)}` },
        }),
      },
      {
        route: 'PUT /mentions/:id/override',
        call: (t) => ({
          url: `/mentions/${t.id(22)}/override`,
          payload: { decision: 'hide' },
        }),
      },
      {
        route: 'POST /review-picks/:pullId/re-evaluate',
        call: (t) => ({ url: `/review-picks/PR_${t.marker}/re-evaluate` }),
      },
      {
        route: 'PUT /summaries/settings',
        refusal: {
          status: [200],
          because: 'it sets the caller’s own choice, and names no workspace',
        },
        call: () => ({
          url: '/summaries/settings',
          payload: { enabled: true },
        }),
      },
      {
        route: 'POST /briefing/regenerate',
        refusal: {
          status: [202],
          because: 'it names nothing, and starts the caller’s own briefing',
        },
        call: () => ({ url: '/briefing/regenerate' }),
      },
    ];
  }

  private static pull(t: IsolationSide): string {
    return `${github}/pulls/PR_${t.marker}`;
  }

  private static snooze(t: IsolationSide): string {
    return `${github}/review-requests/PR_${t.marker}/snooze`;
  }
}
