import { z } from 'zod';
import {
  type WorkspaceSettingOverrides,
  workspaceSettingOverridesSchema,
  type WorkspaceSettingsView,
} from '#lib/api/workspaces/workspace-settings-contracts.ts';
import type { StubWorkspace } from '#support/workspaces/stub-workspaces.ts';

const settingsPath = '/api/workspaces/settings';
const elsewherePath = '/api/workspaces/__stub/settings';

const defaults: WorkspaceSettingsView['defaults'] = {
  briefingMonthlyBudgetUsd: 10,
  summaryMonthlyBudgetUsd: 5,
  mentionMonthlyBudgetUsd: 5,
  reviewPickMonthlyBudgetUsd: 2,
  briefingModel: 'gpt-6-luna',
  briefingHours: [7, 9, 12, 17],
  timeZone: 'America/New_York',
};

const allowedBriefingModels = ['gpt-6-luna', 'gpt-6-sol'];

const unset: WorkspaceSettingOverrides = {
  briefingMonthlyBudgetUsd: null,
  summaryMonthlyBudgetUsd: null,
  mentionMonthlyBudgetUsd: null,
  reviewPickMonthlyBudgetUsd: null,
  briefingModel: null,
  briefingHours: null,
  timeZone: null,
};

export const workspaceSettingsStubPropsSchema = z.object({
  active: z.custom<() => StubWorkspace | null>(
    (value) => value instanceof Function,
  ),
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

interface StubAnswer {
  status: number;
  body: object;
}

/**
 * `GET` and `PUT /api/workspaces/settings`, saving only for a holder of `settings:edit`.
 * `POST /api/workspaces/__stub/settings` with some of the overrides saves them as another owner
 * would. Each save publishes `workspace.settings-changed`.
 */
export class WorkspaceSettingsStub {
  private readonly active: () => StubWorkspace | null;
  private readonly publish: (frame: { type: string; data: object }) => void;
  private overrides = unset;

  constructor(props: z.input<typeof workspaceSettingsStubPropsSchema>) {
    const { active, publish } = workspaceSettingsStubPropsSchema.parse(props);
    this.active = active;
    this.publish = publish;
  }

  reset(): void {
    this.overrides = unset;
  }

  serve(asked: { method: string; pathname: string; body: string }): StubAnswer {
    const workspace = this.active();
    if (workspace === null) {
      return { status: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } };
    }
    if (asked.pathname === elsewherePath) {
      const changes: unknown = JSON.parse(asked.body);
      this.save(
        workspace,
        workspaceSettingOverridesSchema.parse({
          ...this.overrides,
          ...z.record(z.string(), z.unknown()).parse(changes),
        }),
      );
      return { status: 200, body: { status: true } };
    }
    if (asked.method !== 'PUT') {
      return { status: 200, body: this.view() };
    }
    if (!workspace.permissions.includes('settings:edit')) {
      return {
        status: 403,
        body: {
          code: 'WORKSPACE_PERMISSION_DENIED',
          message: 'Your role in this workspace doesn’t allow that.',
        },
      };
    }

    const sent: unknown = JSON.parse(asked.body);
    const parsed = workspaceSettingOverridesSchema.safeParse(sent);
    const model = parsed.data?.briefingModel ?? null;
    if (model !== null && !allowedBriefingModels.includes(model)) {
      return { status: 400, body: { code: 'BRIEFING_MODEL_NOT_OFFERED' } };
    }
    if (!parsed.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    this.save(workspace, parsed.data);
    return { status: 200, body: this.view() };
  }

  private save(
    workspace: StubWorkspace,
    overrides: WorkspaceSettingOverrides,
  ): void {
    this.overrides = overrides;
    this.publish({
      type: 'workspace.settings-changed',
      data: { workspaceId: workspace.id },
    });
  }

  private view(): WorkspaceSettingsView {
    const set = Object.fromEntries(
      Object.entries(this.overrides).filter(([, value]) => value !== null),
    );
    return {
      defaults,
      overrides: this.overrides,
      effective: { ...defaults, ...set },
      allowedBriefingModels,
    };
  }

  static handles(pathname: string): boolean {
    return pathname === settingsPath || pathname === elsewherePath;
  }
}
