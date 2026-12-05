import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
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

const microUsdPerUsd = 1_000_000;

const summarySettingsRoutesPropsSchema = z.object({
  settings: z.custom<SummarySettingsRepository>(),
  budget: z
    .custom<SummaryBudget>()
    .nullable()
    .describe('Null while summaries are not configured and have no budget.'),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * `GET /summaries/settings` and `PUT /summaries/settings`: whether the signed-in person has
 * session summaries on, and where the month's summary budget stands. When summaries are on
 * but not being written, the answer says why: this Dash has no OpenAI key, or the month's
 * budget is used up and summaries resume next month.
 */
export class SummarySettingsRoutes {
  private readonly settings: SummarySettingsRepository;
  private readonly budget: SummaryBudget | null;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly person: SignedInPerson;

  constructor(input: z.input<typeof summarySettingsRoutesPropsSchema>) {
    const props = summarySettingsRoutesPropsSchema.parse(input);
    this.settings = props.settings;
    this.budget = props.budget;
    this.ownerTimeZone = props.ownerTimeZone;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/summaries/settings',
      { schema: { response: { 200: summarySettingsSchema } } },
      async (request) => this.read(await this.signedIn(request)),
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
        const userId = await this.signedIn(request);
        await this.settings.setEnabled({
          userId,
          enabled: request.body.enabled,
        });
        return this.read(userId);
      },
    );
  }

  private async read(userId: string): Promise<SummarySettingsReport> {
    const enabled = await this.settings.enabled({ userId });
    const now = new Date();

    if (this.budget === null) {
      const month = BudgetMonth.of({
        now,
        timeZone: await this.ownerTimeZone.zone(),
      });
      return {
        configured: false,
        enabled,
        budget: { month: month.label, spentUsd: 0, capUsd: 0, reached: false },
        stoppedBecause: enabled ? 'not_configured' : null,
      };
    }

    const standing = await this.budget.standing({ now });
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

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new SummarySignInRequiredError();
    }
    return userId;
  }
}
