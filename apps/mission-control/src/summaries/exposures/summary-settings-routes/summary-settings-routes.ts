import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  type SummarySettingsReport,
  summarySettingsSchema,
  summarySettingsUpdateSchema,
} from '#src/summaries/contracts/summary-settings.ts';
import { SummarySignInRequiredError } from '#src/summaries/errors.ts';
import type { SummarySettingsRepository } from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';
import type { SummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const microUsdPerUsd = 1_000_000;

const summarySettingsRoutesPropsSchema = z.object({
  settings: z.custom<SummarySettingsRepository>(),
  budget: z
    .custom<SummaryBudget>()
    .nullable()
    .describe('Null while summaries are not configured and have no budget.'),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `GET /summaries/settings` and `PUT /summaries/settings`: whether the signed-in person has
 * session summaries on, and where the month's summary budget of their active workspace stands.
 * When summaries are on but not being written, the answer says why: this Dash has no OpenAI
 * key, or the workspace's budget for the month is used up and summaries resume next month.
 */
export class SummarySettingsRoutes {
  private readonly settings: SummarySettingsRepository;
  private readonly budget: SummaryBudget | null;
  private readonly workspaceTimeZones: WorkspaceTimeZoneReader;
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof summarySettingsRoutesPropsSchema>) {
    const props = summarySettingsRoutesPropsSchema.parse(input);
    this.settings = props.settings;
    this.budget = props.budget;
    this.workspaceTimeZones = props.workspaceTimeZones;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/summaries/settings',
      { schema: { response: { 200: summarySettingsSchema } } },
      async (request) => this.read(await this.member(request)),
    );

    app.put(
      '/summaries/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          body: summarySettingsUpdateSchema,
          response: { 200: summarySettingsSchema },
        },
      },
      async (request) => {
        const member = await this.member(request);
        await this.settings.setEnabled({
          userId: member.userId,
          enabled: request.body.enabled,
        });
        return this.read(member);
      },
    );
  }

  private async read(
    member: Pick<ActiveMember, 'userId' | 'workspaceId'>,
  ): Promise<SummarySettingsReport> {
    const { userId, workspaceId } = member;
    const enabled = await this.settings.enabled({ userId });
    const now = new Date();

    if (this.budget === null) {
      const month = BudgetMonth.of({
        now,
        timeZone: await this.workspaceTimeZones.zone({ workspaceId }),
      });
      return {
        configured: false,
        enabled,
        budget: { month: month.label, spentUsd: 0, capUsd: 0, reached: false },
        stoppedBecause: enabled ? 'not_configured' : null,
      };
    }

    const standing = await this.budget.standing({ now, workspaceId });
    return {
      configured: true,
      enabled,
      budget: {
        month: standing.month,
        spentUsd: standing.spentMicroUsd / microUsdPerUsd,
        capUsd: standing.capMicroUsd / microUsdPerUsd,
        reached: standing.reached,
      },
      stoppedBecause:
        enabled && standing.reached ? 'monthly_budget_used' : null,
    };
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new SummarySignInRequiredError();
    }
    return member;
  }
}
