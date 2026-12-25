import { z } from 'zod';
import { GithubFeedItems } from '#support/github/github-feed-items.ts';

const scenarioSchema = z.enum([
  'allowed',
  'installation-missing',
  'login-not-linked',
  'guest-missing',
  'unavailable',
  'guest-unknown',
]);

const chosenSchema = z.object({
  scenario: scenarioSchema.optional(),
  headSha: z.string().optional(),
});

type ReviewsScenario = z.infer<typeof scenarioSchema>;

const submissionSchema = z.object({
  event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']),
  body: z.string().optional(),
  commitId: z.string().min(1),
  idempotencyKey: z.string().min(1),
});

interface ReviewsAnswer {
  status: number;
  body: object;
}

const reviewsPath = '/pulls/';
const sentPath = '/pulls/__stub/reviews';
const ownPullRequest = 'acme-labs/web/pull/90';
const commitPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const states = {
  APPROVE: 'APPROVED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
  COMMENT: 'COMMENTED',
} as const;

/**
 * Mission Control's `GET /pulls/:id/review-state` and
 * `POST /pulls/:id/reviews` for the e2e tests, in memory. The review
 * state follows the scenario `allowed` (the default), `installation-missing`, `login-not-linked`, `guest-missing`,
 * `unavailable` (502) or `guest-unknown`, each choice forgetting the reviews posted before it. With `guest-unknown` the actions are allowed until the first post is
 * refused for missing permission and not after. `acme-labs/web/pull/90` is the person's own pull
 * request, so only Comment is allowed on it. A post whose body contains `throttle` answers 429,
 * `stale` a moved head, `refuse` a GitHub refusal and `unknown` an outcome Mission Control could not
 * settle; `unsafe-link` posts with a review address that is not https. A commit that is not a full SHA is refused with 400, a key sent again gets the stored success, and every post, refused or not, is listed as an attempt.
 * `POST` with `{ headSha }` moves the head the review state names. `GET /pulls/__stub/reviews` lists the reviews posted, and `POST` to it with `{ scenario }` picks the scenario.
 */
export class PullReviewsStub {
  private scenario: ReviewsScenario = 'allowed';
  private posted: object[] = [];
  private attempts: object[] = [];
  private readonly stored = new Map<string, ReviewsAnswer>();
  private headSha = GithubFeedItems.PULL_HEAD_SHA;
  private guestRefused = false;

  reset(): void {
    this.scenario = 'allowed';
    this.posted = [];
    this.attempts = [];
    this.stored.clear();
    this.headSha = GithubFeedItems.PULL_HEAD_SHA;
    this.guestRefused = false;
  }

  /** The answer to a request for a path the stub handles, or null for any other. */
  reply(props: {
    method: string;
    page: string;
    body: string;
    signedIn: boolean;
  }): ReviewsAnswer | null {
    if (!PullReviewsStub.handles(props.page)) {
      return null;
    }
    if (props.page === sentPath) {
      if (props.method === 'POST') {
        this.choose(chosenSchema.parse(JSON.parse(props.body)));
        return { status: 200, body: {} };
      }
      return {
        status: 200,
        body: { reviews: this.posted, attempts: this.attempts },
      };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const id = decodeURIComponent(
      props.page.slice(reviewsPath.length).replace(/\/[^/]+$/u, ''),
    );
    if (props.method === 'POST') {
      return this.post({ id, body: props.body });
    }
    return this.state(id);
  }

  private choose(chosen: z.infer<typeof chosenSchema>): void {
    if (chosen.scenario !== undefined) {
      this.scenario = chosen.scenario;
      this.posted = [];
      this.attempts = [];
      this.stored.clear();
      this.guestRefused = false;
      this.headSha = GithubFeedItems.PULL_HEAD_SHA;
    }
    if (chosen.headSha !== undefined) {
      this.headSha = chosen.headSha;
    }
  }

  private state(id: string): ReviewsAnswer {
    if (this.scenario === 'unavailable') {
      return {
        status: 502,
        body: { code: 'PROVIDER_UNAVAILABLE', message: 'GitHub is down.' },
      };
    }
    const own = PullReviewsStub.notAllowed(
      'own-pull-request',
      'You can’t approve or request changes on your own pull request.',
    );
    const blocked = this.blockedReason();
    const ownBlocked = id === ownPullRequest ? own : null;
    const review = (
      limit: ReturnType<typeof PullReviewsStub.notAllowed> | null,
    ) => blocked ?? limit ?? { allowed: true, reason: null };

    return {
      status: 200,
      body: {
        pullRequestId: id,
        connectionKind: this.scenario.startsWith('guest') ? 'guest' : 'owned',
        postsAs: this.scenario === 'login-not-linked' ? null : 'ada-example',
        headSha: this.headSha,
        actions: {
          approve: review(ownBlocked),
          requestChanges: review(ownBlocked),
          comment: review(null),
        },
      },
    };
  }

  private blockedReason(): ReturnType<
    typeof PullReviewsStub.notAllowed
  > | null {
    if (this.scenario === 'installation-missing') {
      return PullReviewsStub.notAllowed(
        'installation-missing-permission',
        'The Dash GitHub App can’t review pull requests in acme-labs yet. Ask an organisation owner to accept its new permission.',
      );
    }
    if (this.scenario === 'login-not-linked') {
      return PullReviewsStub.notAllowed(
        'github-login-not-linked',
        'No GitHub account linked.',
      );
    }
    if (
      this.scenario === 'guest-missing' ||
      (this.scenario === 'guest-unknown' && this.guestRefused)
    ) {
      return PullReviewsStub.notAllowed(
        'guest-token-missing-permission',
        'Your guest token for acme can’t post reviews. Check it has the repo scope and is authorized for acme single sign-on, then remove it in Settings and add it again.',
      );
    }
    return null;
  }

  private post(props: { id: string; body: string }): ReviewsAnswer {
    const submission = submissionSchema.safeParse(JSON.parse(props.body));
    if (!submission.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    const answer =
      this.stored.get(submission.data.idempotencyKey) ??
      this.decide({ id: props.id, ...submission.data });
    if (answer.status === 200) {
      this.stored.set(submission.data.idempotencyKey, answer);
    }
    this.attempts.push({
      id: props.id,
      ...submission.data,
      status: answer.status,
    });
    return answer;
  }

  private decide(
    props: { id: string } & z.infer<typeof submissionSchema>,
  ): ReviewsAnswer {
    const { event, body = '', commitId } = props;
    if (!commitPattern.test(commitId)) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    if (this.scenario === 'guest-unknown' && !this.guestRefused) {
      this.guestRefused = true;
      return PullReviewsStub.refusal({
        status: 403,
        code: 'REVIEW_NOT_PERMITTED',
        message:
          'Your guest token for acme can’t post reviews. Check it has the repo scope and is authorized for acme single sign-on, then remove it in Settings and add it again.',
      });
    }
    if (commitId !== this.headSha || body.includes('stale')) {
      return PullReviewsStub.refusal({
        status: 409,
        code: 'REVIEW_HEAD_MOVED',
        message: 'The pull request has new commits.',
      });
    }
    const refused = PullReviewsStub.refusalFor(body);
    if (refused !== null) {
      return refused;
    }
    const { id, ...sent } = props;
    this.posted.push({ id, ...sent });
    return {
      status: 200,
      body: {
        submissionId: `submission-${String(this.posted.length)}`,
        event,
        state: states[event],
        url: body.includes('unsafe-link')
          ? 'javascript:alert(1)'
          : `https://github.com/${id}#pullrequestreview-9001`,
        submittedAt: new Date().toISOString(),
        postedAs: 'ada-example',
      },
    };
  }

  /** Whether the stub answers `page`. */
  static handles(page: string): boolean {
    return (
      page === sentPath ||
      (page.startsWith(reviewsPath) &&
        /\/(?:review-state|reviews)$/u.test(page))
    );
  }

  private static refusalFor(body: string): ReviewsAnswer | null {
    if (body.includes('throttle')) {
      return PullReviewsStub.refusal({
        status: 429,
        code: 'REVIEW_THROTTLED',
        message:
          'You have posted a lot of reviews just now. Wait a few minutes, then try again.',
      });
    }
    if (body.includes('refuse')) {
      return PullReviewsStub.refusal({
        status: 422,
        code: 'REVIEW_REFUSED',
        message: 'GitHub refused the review: the comment is not valid.',
      });
    }
    if (body.includes('unknown')) {
      return PullReviewsStub.refusal({
        status: 503,
        code: 'REVIEW_OUTCOME_UNKNOWN',
        message:
          'Dash could not tell whether GitHub took your review. Reload and check the reviews on the pull request before you send it again.',
      });
    }
    return null;
  }

  private static notAllowed(code: string, message: string) {
    return { allowed: false, reason: { code, message } };
  }

  private static refusal(props: {
    status: number;
    code: string;
    message: string;
  }): ReviewsAnswer {
    return {
      status: props.status,
      body: { code: props.code, message: props.message },
    };
  }
}
