import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryReviewPickSets } from '#src/review-picks/__tests__/support/in-memory-review-pick-sets.ts';
import { ReviewPicksRoutes } from '#src/review-picks/exposures/review-picks-routes/review-picks-routes.ts';
import {
  adaId,
  cartPull,
  nodeId,
  now,
  resetsAt,
} from '#src/review-picks/exposures/review-picks-routes/__tests__/support/review-picks-fixtures.ts';
import type {
  ReviewPickBudget,
  ReviewPickBudgetStanding,
} from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { WindowReviewPickReevaluationThrottle } from '#src/review-picks/services/review-pick-reevaluation-throttle/review-pick-reevaluation-throttle.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';

class ReadablePulls implements Pick<PullDetailsRepository, 'pullRequestFor'> {
  asked: { connectedBy: string; nodeId: string }[] = [];

  async pullRequestFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null> {
    this.asked.push(props);
    return props.connectedBy === adaId && props.nodeId === nodeId
      ? cartPull
      : null;
  }
}

class FlippableBudget implements ReviewPickBudget {
  reached = false;

  async standing(): Promise<ReviewPickBudgetStanding> {
    return {
      month: '2026-11',
      spentMicroUsd: this.reached ? 9_990_000 : 2_500_000,
      capMicroUsd: 10_000_000,
      reached: this.reached,
      resetsAt,
    };
  }
}

class RecordingReruns {
  readonly asked: {
    userId: string;
    nodeId: string;
    headSha: string;
  }[] = [];

  async rerun(props: {
    userId: string;
    nodeId: string;
    headSha: string;
  }): Promise<void> {
    this.asked.push(props);
  }
}

export class ServedReviewPicks {
  readonly pulls = new ReadablePulls();
  readonly budget = new FlippableBudget();
  readonly pickSets = new InMemoryReviewPickSets();
  readonly reruns = new RecordingReruns();
  private app: ZodFastifyInstance | undefined;
  private readonly props: { configured: boolean; perPerson: number };

  constructor(props: { configured: boolean; perPerson: number }) {
    this.props = props;
  }

  async start(): Promise<ZodFastifyInstance> {
    const routes = new ReviewPicksRoutes({
      pickSets: this.pickSets,
      budget: this.props.configured ? this.budget : null,
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone: 'UTC' }),
      pullDetails: this.pulls,
      workflows: this.reruns,
      throttle: new WindowReviewPickReevaluationThrottle({
        windowSeconds: 600,
        perPerson: this.props.perPerson,
      }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : { principalId: userId, kind: 'user', expiresAt: now };
        },
      },
    });
    this.app ??= await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [
        {
          plugin: async (app) => {
            routes.register(app);
          },
        },
      ],
    }).build();
    return this.app;
  }

  async get(url: string, userId: string | null = adaId) {
    return (await this.start()).inject({
      url,
      headers: userId === null ? {} : { cookie: `session=${userId}` },
    });
  }

  async reevaluate(id: string = nodeId, userId: string | null = adaId) {
    return (await this.start()).inject({
      method: 'POST',
      url: `/review-picks/${id}/re-evaluate`,
      headers: userId === null ? {} : { cookie: `session=${userId}` },
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}
