import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { GithubFeedBranches } from './github-feed-branches.ts';
import { GithubFeedBusyDay } from './github-feed-busy-day.ts';
import { GithubFeedAvatars } from './avatars/github-feed-avatars.ts';
import { GithubFeedCiDay } from './github-feed-ci-day.ts';
import { GithubFeedGuests } from './guests/github-feed-guests.ts';
import { GithubFeedBotRequests } from './review-queue/github-feed-bot-requests.ts';
import { GithubFeedLongNameRequest } from './review-queue/github-feed-long-name-request.ts';
import { acme, ada, GithubFeedItems, night } from './github-feed-items.ts';
import type { GithubWatchedChecksStub } from './github-watched-checks-stub.ts';

const feedScenarioSchema = z.enum([
  'not-connected',
  'first-sync',
  'empty',
  'populated',
  'dependency-updates',
  'long-repo-name',
  'many-repos',
  'failing',
  'truncated',
  'busy-day',
  'ci-states',
  'ci-multi-failure',
  'ci-three-failures',
]);

const snoozeBodySchema = z.object({
  headSha: z.string().min(1),
  until: z.iso.datetime(),
});

type FeedScenario = z.infer<typeof feedScenarioSchema>;

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /integrations/github/feed` for `GithubStub`. Times are worked out
 * from the moment of the request, so “5 minutes ago” reads the same on every run. Default
 * branches carry the watched state the person's watched checks give them.
 * `POST /integrations/github/__stub/feed?name=…` picks the scenario.
 */
export class GithubFeedStub {
  private scenario: FeedScenario = 'not-connected';
  private readonly watched: GithubWatchedChecksStub;
  private readonly snoozes = new Map<string, string>();
  private snoozeRefused = false;
  private movedHead: string | null = null;

  constructor(props: { watched: GithubWatchedChecksStub }) {
    this.watched = props.watched;
  }

  reset(): void {
    this.scenario = 'not-connected';
    this.snoozes.clear();
    this.snoozeRefused = false;
    this.movedHead = null;
  }

  /** Gives every pull request in the feed `sha` as its head, or its usual head for `null`. */
  moveHead(sha: string | null): void {
    this.movedHead = sha;
  }

  /** Makes the next snoozes and unsnoozes fail until `refuse` is turned off, to show the inline alert. */
  refuseSnoozes(refuse: boolean): void {
    this.snoozeRefused = refuse;
  }

  /** The feed and the snoozes of its review requests, or `null` for any other page. */
  reply(props: {
    request: IncomingMessage;
    page: string;
    body: string;
    signedIn: boolean;
    origin: string;
  }): StubJson | null {
    if (props.page === '/feed') {
      return this.feed({ signedIn: props.signedIn, origin: props.origin });
    }

    const snooze = /^\/review-requests\/([^/]+)\/snooze$/u.exec(props.page);
    if (snooze?.[1] === undefined) {
      return null;
    }
    return this.snooze({
      signedIn: props.signedIn,
      method: props.request.method ?? 'PUT',
      pullRequestId: decodeURIComponent(snooze[1]),
      body: props.body,
    });
  }

  choose(name: string | null): void {
    this.scenario = feedScenarioSchema.parse(name);
    this.movedHead = null;
    this.snoozes.clear();
    this.snoozeRefused = false;
  }

  feed(props: { signedIn: boolean; origin: string }): StubJson {
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.scenario === 'failing') {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }

    const empty = {
      reviewRequests: [],
      myPullRequests: [],
      recentMerges: [],
      releases: [],
      failedRuns: [],
      defaultBranches: [],
      unreadableRepositories: [],
      assignedIssues: [],
    };

    if (this.scenario === 'not-connected') {
      return { status: 200, body: { connections: [], ...empty } };
    }
    if (this.scenario === 'first-sync') {
      return {
        status: 200,
        body: {
          connections: [GithubFeedStub.connection(acme, 'acme-labs', null)],
          ...empty,
        },
      };
    }

    const connections = this.connections();
    if (this.scenario === 'empty') {
      return { status: 200, body: { connections, ...empty } };
    }
    const populated = GithubFeedAvatars.attach({
      body: this.populated(),
      origin: props.origin,
    });
    const movedHead = this.movedHead;
    populated.myPullRequests = populated.myPullRequests.map((pull) => ({
      ...pull,
      headSha: movedHead ?? pull.headSha,
    }));
    populated.reviewRequests = populated.reviewRequests.map((pull) => ({
      ...pull,
      headSha: movedHead ?? pull.headSha,
      snoozedUntil: this.snoozes.get(pull.id) ?? null,
    }));
    return { status: 200, body: { connections, ...populated } };
  }

  private connections() {
    return [
      {
        ...GithubFeedStub.connection(acme, 'acme-labs', 4),
        truncated: this.scenario === 'truncated',
      },
      {
        ...GithubFeedStub.connection(night, 'night-shift', 190),
        lastError: 'GitHub rate-limited the read. Dash will try again soon.',
      },
      GithubFeedStub.connection(ada, 'ada', 4, 'user'),
      ...(this.scenario === 'populated'
        ? [GithubFeedGuests.connection(6)]
        : []),
    ];
  }

  /** `PUT` (with a body) or `DELETE /review-requests/:id/snooze`. */
  private snooze(props: {
    signedIn: boolean;
    method: string;
    pullRequestId: string;
    body: string;
  }): StubJson {
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.snoozeRefused) {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    if (props.method === 'DELETE') {
      this.snoozes.delete(props.pullRequestId);
      return {
        status: 200,
        body: { pullRequestId: props.pullRequestId, snoozedUntil: null },
      };
    }

    const { until } = snoozeBodySchema.parse(JSON.parse(props.body));
    this.snoozes.set(props.pullRequestId, until);
    return {
      status: 200,
      body: { pullRequestId: props.pullRequestId, snoozedUntil: until },
    };
  }

  private populated() {
    const branches = this.branches();
    const guests = this.scenario === 'populated';
    const busyDay =
      this.scenario === 'busy-day'
        ? {
            recentMerges: GithubFeedBusyDay.merges(),
            releases: GithubFeedBusyDay.releases(),
          }
        : {};
    const ciDay = this.scenario.startsWith('ci-')
      ? { releases: GithubFeedCiDay.releases() }
      : {};
    const items = GithubFeedItems.all();
    const extraRequests = this.extraRequests();
    const botRequests =
      extraRequests.length === 0
        ? {}
        : { reviewRequests: [...items.reviewRequests, ...extraRequests] };
    return {
      ...items,
      ...botRequests,
      defaultBranches: this.watched.decorate(
        guests ? [...branches, ...GithubFeedBranches.guest()] : branches,
      ),
      unreadableRepositories: guests ? GithubFeedGuests.unreadable() : [],
      ...busyDay,
      ...ciDay,
    };
  }

  private extraRequests() {
    if (this.scenario === 'dependency-updates') {
      return GithubFeedBotRequests.all();
    }
    if (this.scenario === 'long-repo-name') {
      return GithubFeedLongNameRequest.all();
    }
    return [];
  }

  private branches() {
    if (this.scenario === 'many-repos') {
      return GithubFeedBranches.many(110);
    }
    if (this.scenario === 'ci-states') {
      return GithubFeedBranches.withNothingWatched();
    }
    if (this.scenario === 'ci-multi-failure') {
      return GithubFeedBranches.withTwoWatchedFailures();
    }
    if (this.scenario === 'ci-three-failures') {
      return GithubFeedBranches.withThreeWatchedFailures();
    }
    return GithubFeedBranches.all();
  }

  private static connection(
    id: string,
    accountLogin: string,
    minutesAgo: number | null,
    accountKind: 'organization' | 'user' = 'organization',
  ) {
    return {
      id,
      accountLogin,
      kind: 'owned',
      accountKind,
      lastSyncedAt:
        minutesAgo === null ? null : GithubFeedItems.ago(minutesAgo),
      lastError: null,
      truncated: minutesAgo === null ? null : false,
      defaultBranchNotice: null,
    };
  }
}
