import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { GithubFeedItems } from '#support/github/github-feed-items.ts';

const scenarioSchema = z.enum([
  'fresh',
  'stale',
  'truncated',
  'empty',
  'failed',
  'paused',
  'none',
  'not-configured',
  'down',
]);

const refusalSchema = z.enum(['rate-limited', 'none']);

type Scenario = z.infer<typeof scenarioSchema>;
type Refusal = z.infer<typeof refusalSchema>;

interface StubJson {
  status: number;
  body: object;
  headers?: Record<string, string>;
}

/** The shared event stream the stub publishes on. */
interface ReviewPicksEvents {
  publish(frame: { type: string; data: object }): void;
}

type Line = { kind: 'context' | 'added' | 'removed'; text: string };

/** The one pull request that gets picks of its own, so a test can tell two pull requests apart. */
export const otherPull = 'acme-labs/web/pull/90';
const headSha = GithubFeedItems.PULL_HEAD_SHA;
const earlierSha = 'f0e1d2c3b4a5968778695a4b3c2d1e0f12345678';
const pickedAt = '2026-12-04T10:00:00.000Z';
const resetsAt = '2027-01-01T12:00:00.000Z';
const hostileLine = '<img src="x" onerror="window.__injected = true">';
const longLine = `const summary = [${Array.from({ length: 24 }, (_, index) => `'column-${String(index)}'`).join(', ')}].join(',');`;

/**
 * Mission Control's `GET /review-picks/:pullId` and `GET /review-picks/budget` and
 * `POST /review-picks/:pullId/re-evaluate` for `MissionControlStub`, with `review-picks.ready` on the shared event stream.
 * `POST /review-picks/__stub/scenario?name=…` picks what the read says: `fresh` (picked at the head,
 * with a cut hunk, a hostile line and a long line), `stale` (picked at an earlier head), `truncated`,
 * `empty`, `failed`, `paused` (budget used), `none` (no set yet), `not-configured` or `down` (the read
 * answers 503). `POST /review-picks/__stub/refusal?as=rate-limited` makes re-evaluating answer 429
 * with `retry-after`. Re-evaluating answers 202 and leaves the run in flight until the test sends
 * `POST /review-picks/__stub/ready?id=…&outcome=…&name=…`, which changes what the read says when
 * `name` is given and publishes `review-picks.ready` for the pull request `id`.
 */
export class ReviewPicksStub {
  private scenario: Scenario = 'fresh';
  private refusal: Refusal = 'none';
  private readonly events: ReviewPicksEvents;

  constructor(props: { events: ReviewPicksEvents }) {
    this.events = props.events;
  }

  reset(): void {
    this.scenario = 'fresh';
    this.refusal = 'none';
  }

  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): void {
    const reply = this.route({
      url: props.url,
      method: props.request.method ?? 'GET',
      signedIn: props.signedIn,
    });
    props.response.writeHead(reply.status, {
      ...reply.headers,
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: {
    url: URL;
    method: string;
    signedIn: boolean;
  }): StubJson {
    const { pathname, searchParams } = props.url;
    if (pathname === '/review-picks/__stub/scenario') {
      this.scenario = scenarioSchema.parse(searchParams.get('name'));
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (pathname === '/review-picks/__stub/refusal') {
      this.refusal = refusalSchema.parse(searchParams.get('as'));
      return { status: 200, body: { refusal: this.refusal } };
    }
    if (pathname === '/review-picks/__stub/ready') {
      this.ready(searchParams);
      return { status: 200, body: { sent: true } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (pathname === '/review-picks/budget') {
      return this.scenario === 'down'
        ? {
            status: 503,
            body: { code: 'UNAVAILABLE', message: 'Picks are unavailable.' },
          }
        : { status: 200, body: this.budgetReport() };
    }
    if (props.method === 'POST' && pathname.endsWith('/re-evaluate')) {
      return this.reEvaluate();
    }
    if (this.scenario === 'down') {
      return {
        status: 503,
        body: { code: 'UNAVAILABLE', message: 'Picks are unavailable.' },
      };
    }
    return { status: 200, body: this.report(ReviewPicksStub.pullOf(pathname)) };
  }

  private ready(query: URLSearchParams): void {
    const name = query.get('name');
    if (name !== null) {
      this.scenario = scenarioSchema.parse(name);
    }
    this.events.publish({
      type: 'review-picks.ready',
      data: {
        pullRequestNodeId: query.get('id') ?? '',
        outcome: query.get('outcome') ?? 'picked',
      },
    });
  }

  private reEvaluate(): StubJson {
    if (this.refusal === 'rate-limited') {
      return {
        status: 429,
        headers: { 'retry-after': '240' },
        body: {
          code: 'REVIEW_PICKS_RATE_LIMITED',
          message: 'Too many re-evaluations.',
        },
      };
    }
    if (this.scenario === 'not-configured') {
      return {
        status: 503,
        body: {
          code: 'REVIEW_PICKS_NOT_CONFIGURED',
          message: 'Picks are off.',
        },
      };
    }
    if (this.scenario === 'paused') {
      return {
        status: 409,
        body: {
          code: 'REVIEW_PICKS_BUDGET_USED',
          message: 'The budget is used.',
          resetsAt,
        },
      };
    }
    return { status: 202, body: { status: 'queued' } };
  }

  private budgetReport() {
    const paused = this.scenario === 'paused';
    const off = this.scenario === 'not-configured';
    return {
      configured: !off,
      budget: {
        month: '2026-12',
        spentUsd: off ? 0 : paused ? 9.98 : 2.5,
        capUsd: off ? 0 : 10,
        reached: paused,
        resetsAt,
      },
      stoppedBecause: paused
        ? 'monthly_budget_used'
        : off
          ? 'not_configured'
          : null,
    };
  }

  private report(pullId: string) {
    const paused = this.scenario === 'paused';
    const off = this.scenario === 'not-configured';
    return {
      configured: !off,
      budget: { reached: paused, resetsAt },
      stoppedBecause: paused
        ? 'monthly_budget_used'
        : off
          ? 'not_configured'
          : null,
      headSha,
      picks: this.set(pullId),
    };
  }

  private set(pullId: string) {
    switch (this.scenario) {
      case 'none':
      case 'not-configured':
        return null;
      case 'empty':
        return ReviewPicksStub.setOf({ status: 'empty', picks: [] });
      case 'failed':
        return ReviewPicksStub.setOf({ status: 'failed', picks: [] });
      case 'stale':
        return ReviewPicksStub.setOf({
          status: 'picked',
          picks: ReviewPicksStub.picks(pullId),
          sha: earlierSha,
          outdated: true,
        });
      case 'truncated':
        return ReviewPicksStub.setOf({
          status: 'picked',
          picks: ReviewPicksStub.picks(pullId),
          truncated: true,
        });
      default:
        return ReviewPicksStub.setOf({
          status: 'picked',
          picks: ReviewPicksStub.picks(pullId),
        });
    }
  }

  private static setOf(props: {
    status: 'picked' | 'empty' | 'failed';
    picks: object[];
    sha?: string;
    outdated?: boolean;
    truncated?: boolean;
  }) {
    return {
      status: props.status,
      headSha: props.sha ?? headSha,
      outdated: props.outdated ?? false,
      pickedAt,
      truncated: props.truncated ?? false,
      picks: props.picks,
    };
  }

  private static picks(pullId: string): object[] {
    const lines = (...rows: Line[]) => rows;
    if (pullId === otherPull) {
      return [
        {
          path: 'src/inventory.ts',
          header: '@@ -5,2 +5,3 @@ export function stock',
          newStart: 5,
          newEnd: 7,
          reason: 'Counts stock per warehouse instead of per shelf.',
          lines: lines(
            { kind: 'removed', text: '  return shelves.length;' },
            { kind: 'added', text: '  return warehouses.length;' },
          ),
          moreLines: 0,
        },
      ];
    }
    return [
      {
        path: 'src/cart.ts',
        header: '@@ -38,6 +40,13 @@ export function total',
        newStart: 40,
        newEnd: 52,
        reason: 'Changes how the cart total is rounded.',
        lines: lines(
          { kind: 'context', text: 'export function total(items: Item[]) {' },
          { kind: 'removed', text: '  return sum(items);' },
          {
            kind: 'added',
            text: '  return Math.round(sum(items) * 100) / 100;',
          },
          { kind: 'context', text: '}' },
        ),
        moreLines: 9,
      },
      {
        path: 'src/exports/summary file.ts',
        header: '@@ -1,3 +1,4 @@',
        newStart: 1,
        newEnd: 4,
        reason: 'Builds the summary row from user-supplied names.',
        lines: lines(
          { kind: 'added', text: longLine },
          { kind: 'added', text: hostileLine },
          { kind: 'removed', text: 'const old = true;' },
        ),
        moreLines: 0,
      },
    ];
  }

  private static pullOf(pathname: string): string {
    return decodeURIComponent(pathname.slice('/review-picks/'.length));
  }
}
