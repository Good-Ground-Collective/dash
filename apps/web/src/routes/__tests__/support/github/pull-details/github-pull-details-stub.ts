import { z } from 'zod';
import { GithubFeedReviews } from '#support/github/review-queue/github-feed-reviews.ts';

const detailsScenarioSchema = z.enum([
  'normal',
  'truncated',
  'failing',
  'rate-limited',
]);

type DetailsScenario = z.infer<typeof detailsScenarioSchema>;

interface StubJson {
  status: number;
  body: object;
}

const reviewedPull = 'acme-labs/api/pull/405';
const unbrokenWord = 'x'.repeat(120);

/**
 * Mission Control's `GET /integrations/github/pulls/:id` for `GithubStub`. The review request
 * `acme-labs/api/pull/405` closes issue #101 of a stub epic and an issue no epic owns, and has a
 * conversation with a long body, a long unbroken word, markup that must stay text, a requested
 * team, and the review bot's verdict as the feed stores it; any other id of the feed has an empty
 * one. `POST /integrations/github/__stub/pull-details?name=…` picks `normal`, `truncated`,
 * `failing` (503) or `rate-limited` (429).
 */
export class GithubPullDetailsStub {
  private scenario: DetailsScenario = 'normal';

  reset(): void {
    this.scenario = 'normal';
  }

  choose(name: string | null): void {
    this.scenario = detailsScenarioSchema.parse(name);
  }

  details(props: { id: string; signedIn: boolean; origin: string }): StubJson {
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.scenario === 'failing') {
      return {
        status: 503,
        body: {
          code: 'PULL_REQUEST_UNAVAILABLE',
          message: 'GitHub is not answering right now.',
        },
      };
    }
    if (this.scenario === 'rate-limited') {
      return {
        status: 429,
        body: {
          code: 'PULL_REQUEST_RATE_LIMITED',
          message: 'GitHub rate-limited the read. Try again in a minute.',
        },
      };
    }
    const base = {
      id: props.id,
      connectionKind: 'owned',
      truncated: this.scenario === 'truncated',
    };
    if (props.id !== reviewedPull) {
      return {
        status: 200,
        body: {
          ...base,
          closingIssues: [],
          comments: [],
          reviews: [],
          reviewers: [],
          requestedReviewers: [],
        },
      };
    }
    return {
      status: 200,
      body: {
        ...base,
        closingIssues: GithubPullDetailsStub.closingIssues(),
        ...GithubPullDetailsStub.conversation(props.origin),
      },
    };
  }

  private static closingIssues() {
    const issue = (number: number, title: string) => ({
      repository: 'acme-labs/api',
      number,
      title,
      url: `https://github.com/acme-labs/api/issues/${String(number)}`,
    });
    return [
      issue(101, 'Rate-limit sign-in attempts'),
      issue(9001, 'Retire the export job'),
    ];
  }

  private static conversation(origin: string) {
    const photo = (login: string) =>
      `${origin}/integrations/github/__stub/avatars/${login}.svg`;
    const url = (anchor: string) =>
      `https://github.com/acme-labs/api/pull/405#${anchor}`;
    const botVerdictAt = GithubFeedReviews.ago(1400);
    return {
      comments: [
        {
          author: { login: 'grace', avatarUrl: photo('grace') },
          body: `Dropping the export job.\nIt has no callers.\n\n<b>not bold</b> ${unbrokenWord}`,
          createdAt: GithubFeedReviews.ago(1500),
          url: url('issuecomment-1'),
        },
        {
          author: { login: 'ada', avatarUrl: photo('ada') },
          body: 'Can we keep the CSV endpoint for one more release?',
          createdAt: GithubFeedReviews.ago(600),
          url: url('issuecomment-2'),
        },
      ],
      reviews: [
        {
          author: { login: 'review-bot', avatarUrl: null },
          state: 'COMMENTED',
          body: 'Two notes on the removed job.',
          submittedAt: botVerdictAt,
          commitSha: 'a1b2c3d',
          url: url('pullrequestreview-1'),
        },
        {
          author: { login: 'linus', avatarUrl: photo('linus') },
          state: 'APPROVED',
          body: '',
          submittedAt: GithubFeedReviews.ago(120),
          commitSha: 'a1b2c3d',
          url: url('pullrequestreview-2'),
        },
      ],
      reviewers: [
        {
          login: 'linus',
          state: 'APPROVED',
          submittedAt: GithubFeedReviews.ago(120),
        },
      ],
      requestedReviewers: [
        { kind: 'user', name: 'ada' },
        { kind: 'user', name: 'linus' },
        { kind: 'team', name: 'acme-labs/platform' },
      ],
    };
  }
}
