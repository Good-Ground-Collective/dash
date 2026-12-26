import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  type Briefings,
  briefingsQuerySchema,
  briefingsSchema,
  regenerateAcceptedSchema,
} from '#src/briefing/contracts/briefings.ts';
import {
  BriefingNotConfiguredError,
  BriefingSignInRequiredError,
} from '#src/briefing/errors.ts';
import type { BriefingOwner } from '#src/briefing/contracts/briefing-owner.ts';
import type { BriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import type { BriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { BriefingSettings } from '#src/platform/definitions/config/app-config.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const microUsdPerUsd = 1_000_000;

const briefingRoutesPropsSchema = z.object({
  briefings:
    z.custom<
      Pick<
        BriefingRepository,
        'latestSucceeded' | 'latestRun' | 'history' | 'spentSince' | 'runsSince'
      >
    >(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  workflows: z.custom<Pick<BriefingWorkflows, 'regenerate' | 'running'>>(),
  settings: z.custom<Pick<BriefingSettings, 'monthlyBudgetUsd'>>().nullable(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `GET /briefings`, the signed-in person's latest good briefing in their active workspace, their
 * latest run, any run in progress and recent history there, and this month's instance-wide spend
 * against the budget. `POST /briefing/regenerate` starts a run for them in that workspace, or joins
 * the one already queued or running there. Both refuse a person with no active workspace.
 */
export class BriefingRoutes {
  private readonly briefings: Pick<
    BriefingRepository,
    'latestSucceeded' | 'latestRun' | 'history' | 'spentSince' | 'runsSince'
  >;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly workflows: Pick<BriefingWorkflows, 'regenerate' | 'running'>;
  private readonly settings: Pick<BriefingSettings, 'monthlyBudgetUsd'> | null;
  private readonly members: SignedInMember;

  constructor(input: z.input<typeof briefingRoutesPropsSchema>) {
    const props = briefingRoutesPropsSchema.parse(input);
    this.briefings = props.briefings;
    this.ownerTimeZone = props.ownerTimeZone;
    this.workflows = props.workflows;
    this.settings = props.settings;
    this.members = new SignedInMember({
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/briefings',
      {
        schema: {
          querystring: briefingsQuerySchema,
          response: { 200: briefingsSchema },
        },
      },
      async (request) =>
        this.read({
          ...(await this.signedIn(request)),
          limit: request.query.limit,
        }),
    );

    app.post(
      '/briefing/regenerate',
      {
        config: RouteWrites.browser(),
        schema: { response: { 202: regenerateAcceptedSchema } },
      },
      async (request, reply) => {
        const owner = await this.signedIn(request);
        if (this.settings === null) {
          throw new BriefingNotConfiguredError();
        }
        const { runId } = await this.workflows.regenerate({
          ...owner,
          trigger: 'manual',
        });
        return reply.code(202).send({ runId });
      },
    );
  }

  private async read(
    props: BriefingOwner & { limit: number },
  ): Promise<Briefings> {
    const month = BudgetMonth.of({
      now: new Date(),
      timeZone: await this.ownerTimeZone.zone(),
    });
    if (this.settings === null) {
      return {
        configured: false,
        latest: null,
        lastRun: null,
        history: [],
        budget: {
          month: month.label,
          spentUsd: 0,
          capUsd: 0,
          runs: 0,
          reached: false,
        },
        running: null,
      };
    }

    const [latest, lastRun, history, spentMicroUsd, runs, running] =
      await Promise.all([
        this.briefings.latestSucceeded(props),
        this.briefings.latestRun(props),
        this.briefings.history(props),
        this.briefings.spentSince({ since: month.startsAt }),
        this.briefings.runsSince({ since: month.startsAt }),
        this.workflows.running(props),
      ]);
    const spentUsd = spentMicroUsd / microUsdPerUsd;
    const capUsd = this.settings.monthlyBudgetUsd;

    return {
      configured: true,
      latest,
      lastRun,
      history,
      budget: {
        month: month.label,
        spentUsd,
        capUsd,
        runs,
        reached: spentUsd >= capUsd,
      },
      running,
    };
  }

  private async signedIn(request: FastifyRequest): Promise<BriefingOwner> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new BriefingSignInRequiredError();
    }
    return { userId: member.userId, workspaceId: member.workspaceId };
  }
}
