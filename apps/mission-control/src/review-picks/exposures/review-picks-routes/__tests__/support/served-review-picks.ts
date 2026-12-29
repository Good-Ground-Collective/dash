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
  graceId,
  graceWorkspaceId,
  nodeId,
  now,
  resetsAt,
} from '#src/review-picks/exposures/review-picks-routes/__tests__/support/review-picks-fixtures.ts';
import type {
  ReviewPickBudget,
  ReviewPickBudgetStanding,
} from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import type { ReviewPickSet } from '#src/review-picks/contracts/review-pick-set.ts';
import {
  type ReviewPickReevaluationThrottle,
  WindowReviewPickReevaluationThrottle,
} from '#src/review-picks/services/review-pick-reevaluation-throttle/review-pick-reevaluation-throttle.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

class ReadablePulls implements Pick<PullDetailsRepository, 'pullRequestFor'> {
  asked: { workspaceId: string; userId: string; nodeId: string }[] = [];

  async pullRequestFor(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null> {
    this.asked.push(props);
    return props.workspaceId === foundingWorkspaceId && props.nodeId === nodeId
      ? cartPull
      : null;
  }
}

class CountedPickSets extends InMemoryReviewPickSets {
  latestCalls = 0;

  override async latest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ReviewPickSet | null> {
    this.latestCalls += 1;
    return super.latest(props);
  }
}

class CountedThrottle implements ReviewPickReevaluationThrottle {
  attempts = 0;
  private readonly window: ReviewPickReevaluationThrottle;

  constructor(window: ReviewPickReevaluationThrottle) {
    this.window = window;
  }

  attempt(props: { userId: string }): void {
    this.attempts += 1;
    this.window.attempt(props);
  }
}

class FlippableBudget implements ReviewPickBudget {
  reached = false;
  standingCalls = 0;
  readonly askedFor: string[] = [];

  async standing(props: {
    workspaceId: string;
  }): Promise<ReviewPickBudgetStanding> {
    this.standingCalls += 1;
    this.askedFor.push(props.workspaceId);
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
    workspaceId: string;
    nodeId: string;
    headSha: string;
  }[] = [];

  async rerun(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    headSha: string;
  }): Promise<void> {
    this.asked.push(props);
  }
}

/** The workspace each person's session is in: Ada's reaches the cart pull request and Grace's doesn't. */
const homeWorkspaces = new Map([
  [adaId, foundingWorkspaceId],
  [graceId, graceWorkspaceId],
]);

export class ServedReviewPicks {
  readonly pulls = new ReadablePulls();
  readonly budget = new FlippableBudget();
  readonly pickSets = new CountedPickSets();
  readonly throttle: CountedThrottle;
  readonly reruns = new RecordingReruns();
  private readonly members: MemoryMemberRow[] = [...homeWorkspaces].map(
    ([userId, workspaceId]) => ({
      userId,
      workspaceId,
      role: 'owner',
      lastUsedAt: null,
      createdAt: now,
    }),
  );
  private app: ZodFastifyInstance | undefined;
  private readonly props: {
    configured: boolean;
    perPerson: number;
    zones?: Record<string, string>;
  };

  constructor(props: {
    configured: boolean;
    perPerson: number;
    zones?: Record<string, string>;
  }) {
    this.props = props;
    this.throttle = new CountedThrottle(
      new WindowReviewPickReevaluationThrottle({
        windowSeconds: 600,
        perPerson: props.perPerson,
      }),
    );
  }

  async start(): Promise<ZodFastifyInstance> {
    const routes = new ReviewPicksRoutes({
      pickSets: this.pickSets,
      budget: this.props.configured ? this.budget : null,
      workspaceTimeZones: new FixedWorkspaceTimeZones({
        zones: this.props.zones,
      }),
      pullDetails: this.pulls,
      workflows: this.reruns,
      throttle: this.throttle,
      workspaces: new InMemoryWorkspaces({ members: this.members }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: 'user',
                expiresAt: now,
                workspaceId: homeWorkspaces.get(userId) ?? null,
              };
        },
      },
    });
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        {
          plugin: async (app) => {
            routes.register(app);
          },
        },
      ],
    }).build();
    return this.app;
  }

  /** Takes Ada out of the workspace her session names. */
  removeAda(): void {
    this.members.splice(0, 1);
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
