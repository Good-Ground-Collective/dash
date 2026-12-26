import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  type ReviewPicksBudgetReport,
  type ReviewPicksReport,
  reviewPicksBudgetReportSchema,
  reviewPicksQueuedSchema,
  reviewPicksReportSchema,
} from '#src/review-picks/contracts/review-picks-report.ts';
import {
  ReviewPicksBudgetUsedError,
  ReviewPicksNotConfiguredError,
  ReviewPicksPullRequestUnknownError,
  ReviewPicksRateLimitedError,
  ReviewPicksSignInRequiredError,
} from '#src/review-picks/errors.ts';
import type { ReviewPickSetsRepository } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';
import type { ReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import type { ReviewPickReevaluationThrottle } from '#src/review-picks/services/review-pick-reevaluation-throttle/review-pick-reevaluation-throttle.ts';
import type { ReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const microUsdPerUsd = 1_000_000;

const reviewPicksRoutesPropsSchema = z.object({
  pickSets: z.custom<Pick<ReviewPickSetsRepository, 'latest'>>(),
  budget: z
    .custom<ReviewPickBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  pullDetails: z.custom<Pick<PullDetailsRepository, 'pullRequestFor'>>(),
  workflows: z.custom<Pick<ReviewPickWorkflows, 'rerun'>>(),
  throttle: z.custom<ReviewPickReevaluationThrottle>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

const reviewPicksParamsSchema = z.object({
  pullId: z
    .string()
    .min(1)
    .max(100)
    .describe('GitHub’s node id of the pull request, as the feed reports it.'),
});

/**
 * The lines picked for a pull request, for the person reading it. Both pull request routes first
 * check the connections of the person's active workspace reach the pull request, and pick sets are kept for each
 * workspace. `GET /review-picks/:pullId` returns the workspace's latest set with where the budget
 * for picking stands, `GET /review-picks/budget` returns only that budget for Settings, which has
 * no pull request to name, and `POST /review-picks/:pullId/re-evaluate` queues a new run through the
 * same budget gate and answers at once; the result arrives as the `review-picks.ready` event.
 * A person's re-evaluations are limited, and the refusal carries `retry-after`.
 */
export class ReviewPicksRoutes {
  private readonly pickSets: Pick<ReviewPickSetsRepository, 'latest'>;
  private readonly budget: ReviewPickBudget | null;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly pullDetails: Pick<PullDetailsRepository, 'pullRequestFor'>;
  private readonly workflows: Pick<ReviewPickWorkflows, 'rerun'>;
  private readonly throttle: ReviewPickReevaluationThrottle;
  private readonly person: SignedInPerson;
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof reviewPicksRoutesPropsSchema>) {
    const props = reviewPicksRoutesPropsSchema.parse(input);
    this.pickSets = props.pickSets;
    this.budget = props.budget;
    this.ownerTimeZone = props.ownerTimeZone;
    this.pullDetails = props.pullDetails;
    this.workflows = props.workflows;
    this.throttle = props.throttle;
    this.person = new SignedInPerson({ identity: props.identity });
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/review-picks/budget',
      { schema: { response: { 200: reviewPicksBudgetReportSchema } } },
      async (request) => {
        await this.signedIn(request);
        return this.budgetReport();
      },
    );

    app.get(
      '/review-picks/:pullId',
      {
        schema: {
          params: reviewPicksParamsSchema,
          response: { 200: reviewPicksReportSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.member(request);
        const target = await this.readable({
          workspaceId,
          userId,
          nodeId: request.params.pullId,
        });
        return this.report({
          workspaceId,
          nodeId: request.params.pullId,
          target,
        });
      },
    );

    app.post(
      '/review-picks/:pullId/re-evaluate',
      {
        config: RouteWrites.browser(),
        schema: {
          params: reviewPicksParamsSchema,
          response: { 202: reviewPicksQueuedSchema },
        },
      },
      async (request, reply) => {
        try {
          const { userId, workspaceId } = await this.member(request);
          const nodeId = request.params.pullId;
          const target = await this.readable({ workspaceId, userId, nodeId });
          await this.reevaluate({ userId, workspaceId, nodeId, target });
          return await reply.code(202).send({ status: 'queued' });
        } catch (error) {
          return ReviewPicksRoutes.refusal({ error, reply });
        }
      },
    );
  }

  private async reevaluate(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    target: PullRequestTarget;
  }): Promise<void> {
    this.throttle.attempt({ userId: props.userId });

    if (this.budget === null) {
      throw new ReviewPicksNotConfiguredError();
    }
    const standing = await this.budget.standing({ now: new Date() });
    if (standing.reached) {
      throw new ReviewPicksBudgetUsedError({ resetsAt: standing.resetsAt });
    }

    await this.workflows.rerun({
      userId: props.userId,
      workspaceId: props.workspaceId,
      nodeId: props.nodeId,
      headSha: props.target.headSha,
    });
  }

  private async report(props: {
    workspaceId: string;
    nodeId: string;
    target: PullRequestTarget;
  }): Promise<ReviewPicksReport> {
    const set = await this.pickSets.latest({
      workspaceId: props.workspaceId,
      nodeId: props.nodeId,
    });
    const budget = await this.budgetReport();
    return {
      ...budget,
      headSha: props.target.headSha,
      picks:
        set === null
          ? null
          : {
              status: set.status,
              headSha: set.headSha,
              outdated: set.headSha !== props.target.headSha,
              pickedAt: set.pickedAt.toISOString(),
              truncated: set.truncated,
              picks: set.picks.map((pick) => ({
                path: pick.path,
                header: pick.header,
                newStart: pick.newStart,
                newEnd: pick.newEnd,
                reason: pick.reason,
                lines: pick.lines,
                moreLines: pick.moreLines,
              })),
            },
    };
  }

  private async budgetReport(): Promise<ReviewPicksBudgetReport> {
    const now = new Date();
    if (this.budget === null) {
      const month = BudgetMonth.of({
        now,
        timeZone: await this.ownerTimeZone.zone(),
      });
      return {
        configured: false,
        budget: {
          month: month.label,
          spentUsd: 0,
          capUsd: 0,
          reached: false,
          resetsAt: month.endsAt.toISOString(),
        },
        stoppedBecause: 'not_configured',
      };
    }

    const standing = await this.budget.standing({ now });
    return {
      configured: true,
      budget: {
        month: standing.month,
        spentUsd: standing.spentMicroUsd / microUsdPerUsd,
        capUsd: standing.capMicroUsd / microUsdPerUsd,
        reached: standing.reached,
        resetsAt: standing.resetsAt.toISOString(),
      },
      stoppedBecause: standing.reached ? 'monthly_budget_used' : null,
    };
  }

  private async readable(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<PullRequestTarget> {
    const target = await this.pullDetails.pullRequestFor({
      workspaceId: props.workspaceId,
      userId: props.userId,
      nodeId: props.nodeId,
    });
    if (target === null) {
      throw new ReviewPicksPullRequestUnknownError({ id: props.nodeId });
    }
    return target;
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ReviewPicksSignInRequiredError();
    }
    return member;
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ReviewPicksSignInRequiredError();
    }
    return userId;
  }

  /** Adds what the client needs to the refusals that carry more than a message: `retry-after` for a throttled click and `resetsAt` for a spent budget. */
  private static async refusal(props: {
    error: unknown;
    reply: FastifyReply;
  }): Promise<FastifyReply> {
    const { error, reply } = props;
    if (error instanceof ReviewPicksRateLimitedError) {
      void reply.header('retry-after', String(error.retryAfterSeconds));
    }
    if (error instanceof ReviewPicksBudgetUsedError) {
      return reply.code(error.statusCode).send({
        statusCode: error.statusCode,
        code: error.code,
        error: 'Conflict',
        message: error.message,
        resetsAt: error.resetsAt.toISOString(),
      });
    }
    throw error;
  }
}
