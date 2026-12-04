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
const longNote = Array.from(
  { length: 40 },
  (_, index) => `note${String(index)}`,
).join(' ');

/**
 * Mission Control's `GET /integrations/github/pulls/:id` for `GithubStub`. The review request
 * `acme-labs/api/pull/405` closes issue #101 of a stub epic and an issue no epic owns, mentions two
 * tickets its connection has rules for, and has a
 * conversation with a long unbroken word, GitHub-rendered markdown, hostile markup that must be
 * stripped, a long bot summary that collapses, a requested team, and the review bot's verdict as the feed stores it; any other id of the feed has an empty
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
          description: { body: '', bodyHtml: '' },
          closingIssues: [],
          ticketLinks: { links: [], hasRules: false },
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
        description: GithubPullDetailsStub.description(),
        closingIssues: GithubPullDetailsStub.closingIssues(),
        ticketLinks: GithubPullDetailsStub.ticketLinks(),
        ...GithubPullDetailsStub.conversation(props.origin),
      },
    };
  }

  /** A short description whose collapsed section is tall once opened, so opening it must not clip it behind Show all. */
  private static description() {
    const steps = Array.from(
      { length: 24 },
      (_, index) => `<li>Rollout step ${String(index + 1)}</li>`,
    ).join('');
    return {
      body: 'Retires the nightly export job.',
      bodyHtml: `<p>Retires the nightly export job and keeps the CSV endpoint.</p><details><summary>Rollout plan</summary><ol>${steps}</ol></details>`,
    };
  }

  /** Two tickets the connection's rules found, the second under a host and key long enough to need wrapping on a phone. */
  private static ticketLinks() {
    const longHost =
      'tickets-for-the-platform-reliability-team.internal.example.com';
    const longKey = `OPS-${'1234567890'.repeat(4)}`;
    return {
      links: [
        {
          key: 'ABC-7',
          url: 'https://example.atlassian.net/browse/ABC-7',
          host: 'example.atlassian.net',
        },
        {
          key: longKey,
          url: `https://${longHost}/ops/${longKey}`,
          host: longHost,
        },
      ],
      hasRules: true,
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

  /** What GitHub renders for a bot summary: an alert, a table, a list, code and a collapsed section, long enough to collapse, with its hidden state marker already gone. */
  private static botSummary(): string {
    const rows = Array.from(
      { length: 12 },
      (_, index) =>
        `<tr><td>src/jobs/exports/scheduled/nightly/ExportJobRunner-${String(index)}.ts</td><td>Removed with no remaining callers in this change set</td><td>${String(index * 3)}</td></tr>`,
    ).join('');
    return [
      '<div class="markdown-alert markdown-alert-tip"><p class="markdown-alert-title">Tip</p><p>Two notes on the removed job.</p></div>',
      '<h3>Files</h3>',
      `<table><thead><tr><th>File</th><th>Note</th><th>Lines</th></tr></thead><tbody>${rows}</tbody></table>`,
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled> Remove the export job</li><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled checked> Keep the CSV endpoint</li></ul>',
      '<pre><code>await queue.remove("export-job", { everywhere: true, dryRun: false, reason: "no callers remain" });</code></pre>',
      '<details><summary>Review details</summary><p>Checked 41 files.</p></details>',
      '<p>Last line of the summary.</p>',
    ].join('');
  }

  /** A comment that is short in a wide page and tall in a narrow one. */
  private static wrappingComment(origin: string) {
    return {
      author: {
        login: 'grace',
        avatarUrl: `${origin}/integrations/github/__stub/avatars/grace.svg`,
      },
      body: longNote,
      bodyHtml: `<p>${longNote} ${longNote} ${longNote}</p>`,
      createdAt: GithubFeedReviews.ago(60),
      url: 'https://github.com/acme-labs/api/pull/405#issuecomment-3',
    };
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
          body: `Dropping the export job.\nIt has no callers.\n\n**bold** ${unbrokenWord}`,
          bodyHtml: `<p>Dropping the export job.<br>It has no callers.</p><p><strong>bold</strong> ${unbrokenWord} <a href="https://github.com/acme-labs/api/issues/101">#101</a></p><script>window.__injected = true</script><img src="https://camo.githubusercontent.com/missing.png" onerror="window.__injected = true"><a href="javascript:window.__injected=true">unsafe</a>`,
          createdAt: GithubFeedReviews.ago(1500),
          url: url('issuecomment-1'),
        },
        {
          author: { login: 'ada', avatarUrl: photo('ada') },
          body: 'Can we keep the CSV endpoint for one more release?',
          bodyHtml: '<p>Can we keep the CSV endpoint for one more release?</p>',
          createdAt: GithubFeedReviews.ago(600),
          url: url('issuecomment-2'),
        },
        GithubPullDetailsStub.wrappingComment(origin),
      ],
      reviews: [
        {
          author: { login: 'review-bot', avatarUrl: null },
          state: 'COMMENTED',
          body: `<!-- review-bot:state {"round":2} -->\nTwo notes on the removed job.`,
          bodyHtml: GithubPullDetailsStub.botSummary(),
          submittedAt: botVerdictAt,
          commitSha: 'a1b2c3d',
          url: url('pullrequestreview-1'),
        },
        {
          author: { login: 'linus', avatarUrl: photo('linus') },
          state: 'APPROVED',
          body: '',
          bodyHtml: '',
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
