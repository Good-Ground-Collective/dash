import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  type WorkspaceSettingOverrides,
  type WorkspaceSettingOverridesInUsd,
  workspaceSettingOverridesInUsdSchema,
  type WorkspaceSettingsView,
  workspaceSettingsViewInUsdSchema,
  type WorkspaceSettingValues,
  type WorkspaceSettingValuesInUsd,
} from '#src/workspaces/contracts/workspace-settings.ts';
import { WorkspaceSignInRequiredError } from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';
import type { WorkspaceSettingsUpdates } from '#src/workspaces/services/workspace-settings-updates/workspace-settings-updates.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const microUsdPerUsd = 1_000_000;

const workspaceSettingsRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  settings: z.custom<WorkspaceSettings>(),
  updates: z.custom<WorkspaceSettingsUpdates>(),
});

/**
 * `GET /api/workspaces/settings` returns the active workspace's defaults, overrides and effective
 * values to any member. `PUT /api/workspaces/settings` replaces the overrides, where `null` goes
 * back to the default, for a member holding `settings:edit`, and answers the fresh view. Budgets
 * cross the wire in US dollars.
 */
export class WorkspaceSettingsRoutes {
  private readonly members: SignedInMember;
  private readonly authorization: WorkspaceAuthorization;
  private readonly settings: WorkspaceSettings;
  private readonly updates: WorkspaceSettingsUpdates;

  constructor(input: z.input<typeof workspaceSettingsRoutesPropsSchema>) {
    const props = workspaceSettingsRoutesPropsSchema.parse(input);
    this.members = new SignedInMember(props);
    this.authorization = props.authorization;
    this.settings = props.settings;
    this.updates = props.updates;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/workspaces/settings',
      { schema: { response: { 200: workspaceSettingsViewInUsdSchema } } },
      async (request) => {
        const { workspaceId } = await this.member(request);
        return this.viewInUsd(await this.settings.effective({ workspaceId }));
      },
    );

    app.put(
      '/api/workspaces/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          body: workspaceSettingOverridesInUsdSchema,
          response: { 200: workspaceSettingsViewInUsdSchema },
        },
      },
      async (request) => {
        await this.member(request);
        const { workspaceId } = await this.authorization.require({
          request,
          permission: 'settings:edit',
        });

        await this.settings.put({
          workspaceId,
          overrides: this.inMicroUsd(request.body),
        });
        this.updates.announce({ workspaceId });

        return this.viewInUsd(await this.settings.effective({ workspaceId }));
      },
    );
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new WorkspaceSignInRequiredError();
    }
    return member;
  }

  private viewInUsd(view: WorkspaceSettingsView) {
    return {
      defaults: this.inUsd(view.defaults),
      overrides: this.inUsd(view.overrides),
      effective: this.inUsd(view.effective),
      allowedBriefingModels: view.allowedBriefingModels,
    };
  }

  private inUsd(values: WorkspaceSettingValues): WorkspaceSettingValuesInUsd;
  private inUsd(
    overrides: WorkspaceSettingOverrides,
  ): WorkspaceSettingOverridesInUsd;
  private inUsd(
    settings: WorkspaceSettingOverrides,
  ): WorkspaceSettingOverridesInUsd {
    return {
      briefingMonthlyBudgetUsd: this.usd(
        settings.briefingMonthlyBudgetMicroUsd,
      ),
      summaryMonthlyBudgetUsd: this.usd(settings.summaryMonthlyBudgetMicroUsd),
      mentionMonthlyBudgetUsd: this.usd(settings.mentionMonthlyBudgetMicroUsd),
      reviewPickMonthlyBudgetUsd: this.usd(
        settings.reviewPickMonthlyBudgetMicroUsd,
      ),
      briefingModel: settings.briefingModel,
      briefingHours: settings.briefingHours,
      timeZone: settings.timeZone,
    };
  }

  private inMicroUsd(
    body: WorkspaceSettingOverridesInUsd,
  ): WorkspaceSettingOverrides {
    return {
      briefingMonthlyBudgetMicroUsd: this.microUsd(
        body.briefingMonthlyBudgetUsd,
      ),
      summaryMonthlyBudgetMicroUsd: this.microUsd(body.summaryMonthlyBudgetUsd),
      mentionMonthlyBudgetMicroUsd: this.microUsd(body.mentionMonthlyBudgetUsd),
      reviewPickMonthlyBudgetMicroUsd: this.microUsd(
        body.reviewPickMonthlyBudgetUsd,
      ),
      briefingModel: body.briefingModel,
      briefingHours: body.briefingHours,
      timeZone: body.timeZone,
    };
  }

  private usd(microUsd: number | null): number | null {
    return microUsd === null ? null : microUsd / microUsdPerUsd;
  }

  private microUsd(usd: number | null): number | null {
    return usd === null ? null : Math.round(usd * microUsdPerUsd);
  }
}
