import { FakeGuestGithub } from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestActivityFeed } from '#src/services/github-guest/github-guest-activity-feed.ts';
import {
  GuestGithubPayloads,
  headSha,
  storefront,
} from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

export const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';
export const apiRepo = `/repos/${storefront}`;

/** What `acme-widgets` shows ada-example: a review request, a pull request of hers whose build fails, and an assigned issue. */
export class AcmeWidgetsGithub {
  readonly github = new FakeGuestGithub();
  readonly feed = new GithubGuestActivityFeed({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
  });

  constructor() {
    this.withSearches();
    this.withPulls();
    this.withChecks();
  }

  read() {
    return this.feed.read({
      connectionId,
      organization: 'acme-widgets',
      token: 'github_pat_acme_widgets_fake',
    });
  }

  private withSearches(): void {
    const search = (
      nodeId: string,
      number: number,
      kind: 'pull' | 'issue',
      author: string,
    ) => GuestGithubPayloads.searchItem({ nodeId, number, kind, author });
    this.github
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'ada-example' }, headers: { etag: '"user"' } },
      })
      .on({
        method: 'GET',
        path: '/search/issues',
        reply: (call) => {
          const q = call.query.get('q') ?? '';
          const found = q.includes('review-requested:@me')
            ? [search('PR_review', 7, 'pull', 'grace-example')]
            : q.includes('author:@me')
              ? [search('PR_mine', 12, 'pull', 'ada-example')]
              : [search('I_assigned', 3, 'issue', 'grace-example')];
          return {
            body: { total_count: found.length, items: found },
            headers: { etag: `"${q}"` },
          };
        },
      })
      .on({
        method: 'GET',
        path: apiRepo,
        reply: { body: GuestGithubPayloads.repository() },
      });
  }

  private withPulls(): void {
    this.github
      .on({
        method: 'GET',
        path: `${apiRepo}/pulls/7`,
        reply: {
          body: GuestGithubPayloads.pull({
            nodeId: 'PR_review',
            number: 7,
            author: 'grace-example',
          }),
        },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/pulls/7/reviews`,
        reply: { body: GuestGithubPayloads.reviews() },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/pulls/12/reviews`,
        reply: { body: [] },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/pulls/12`,
        reply: {
          body: GuestGithubPayloads.pull({
            nodeId: 'PR_mine',
            number: 12,
            author: 'ada-example',
          }),
        },
      });
  }

  private withChecks(): void {
    this.github
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/check-runs`,
        reply: { body: GuestGithubPayloads.checkRuns() },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/commits/${headSha}/status`,
        reply: { body: GuestGithubPayloads.commitStatus() },
      })
      .on({
        method: 'GET',
        path: `${apiRepo}/actions/runs`,
        reply: { body: GuestGithubPayloads.workflowRuns() },
      });
  }
}
