import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import {
  filteredMentionSchema,
  filteredMentionsSchema,
  mentionDismissalSchema,
  mentionOverrideSchema,
} from '#src/mentions/contracts/filtered-mentions.ts';
import {
  type MentionClassificationReport,
  mentionClassificationReportSchema,
} from '#src/mentions/contracts/mention-classification-report.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { MentionSignInRequiredError } from '#src/mentions/errors.ts';
import type { MentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import type { MentionVerdictReview } from '#src/mentions/services/mention-verdict-review/mention-verdict-review.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const microUsdPerUsd = 1_000_000;

const mentionRoutesPropsSchema = z.object({
  review: z.custom<MentionVerdictReview>(),
  budget: z
    .custom<MentionBudget>()
    .nullable()
    .describe('Null while mentions are not judged and have no budget.'),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

const mentionIdParamsSchema = z.object({ id: z.uuid() });

/**
 * What the classifier made of the signed-in person's mentions in their active workspace.
 * `GET /mentions/filtered` lists them with their verdicts so the filter can be checked,
 * `PUT /mentions/:id/override` shows or hides one against the classifier's call,
 * `POST /mentions/dismiss` hides the mention behind a Needs you item, and
 * `GET /mentions/classification` says where the month's budget stands and whether mentions
 * are being shown without being judged.
 */
export class MentionRoutes {
  private readonly review: MentionVerdictReview;
  private readonly budget: MentionBudget | null;
  private readonly workspaceTimeZones: WorkspaceTimeZoneReader;
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof mentionRoutesPropsSchema>) {
    const props = mentionRoutesPropsSchema.parse(input);
    this.review = props.review;
    this.budget = props.budget;
    this.workspaceTimeZones = props.workspaceTimeZones;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/mentions/filtered',
      { schema: { response: { 200: filteredMentionsSchema } } },
      async (request) => ({
        threshold: mentionClassificationLimits.actionableThreshold,
        mentions: await this.review.filtered(await this.member(request)),
      }),
    );

    app.put(
      '/mentions/:id/override',
      {
        config: RouteWrites.browser(),
        schema: {
          params: mentionIdParamsSchema,
          body: mentionOverrideSchema,
          response: { 200: filteredMentionSchema },
        },
      },
      async (request) =>
        this.review.choose({
          ...(await this.member(request)),
          mentionId: request.params.id,
          decision: request.body.decision,
          now: new Date(),
        }),
    );

    app.post(
      '/mentions/dismiss',
      {
        config: RouteWrites.browser(),
        schema: {
          body: mentionDismissalSchema,
          response: { 200: filteredMentionSchema },
        },
      },
      async (request) =>
        this.review.dismiss({
          ...(await this.member(request)),
          provider: request.body.provider,
          externalId: request.body.externalId,
          now: new Date(),
        }),
    );

    app.get(
      '/mentions/classification',
      { schema: { response: { 200: mentionClassificationReportSchema } } },
      async (request) => this.report(await this.member(request)),
    );
  }

  private async report(props: {
    workspaceId: string;
  }): Promise<MentionClassificationReport> {
    const now = new Date();
    if (this.budget === null) {
      const month = BudgetMonth.of({
        now,
        timeZone: await this.workspaceTimeZones.zone({
          workspaceId: props.workspaceId,
        }),
      });
      return {
        configured: false,
        budget: { month: month.label, spentUsd: 0, capUsd: 0, reached: false },
        stoppedBecause: 'not_configured',
      };
    }

    const standing = await this.budget.standing({
      now,
      workspaceId: props.workspaceId,
    });
    return {
      configured: true,
      budget: {
        month: standing.month,
        spentUsd: standing.spentMicroUsd / microUsdPerUsd,
        capUsd: standing.capMicroUsd / microUsdPerUsd,
        reached: standing.reached,
      },
      stoppedBecause: standing.reached ? 'monthly_budget_used' : null,
    };
  }

  private async member(
    request: FastifyRequest,
  ): Promise<Pick<ActiveMember, 'userId' | 'workspaceId'>> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new MentionSignInRequiredError();
    }
    return { userId: member.userId, workspaceId: member.workspaceId };
  }
}
