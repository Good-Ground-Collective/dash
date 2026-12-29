import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { InMemoryBriefingRepository } from '#src/briefing/__tests__/support/in-memory-briefings.ts';
import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import {
  InMemoryWorkspaceSettingsRepository,
  testBriefingModels,
  testBudgetDefaults,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import { StoredWorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';
import { FakeBriefingWorkflows } from '#src/briefing/__tests__/support/fake-briefing-workflows.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  adaId,
  fixedNow,
  graceId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

/**
 * The briefing module over in-memory runs, with both workspaces in `America/New_York` and a
 * briefing budget of 1 US dollar unless the test says otherwise. Ada and Grace are members of the
 * founding workspace and of `otherWorkspaceId`. A `session=<user id>` cookie signs
 * that person in, acting in the workspace its `workspace` cookie names, and `kind=service` makes
 * the session a service's.
 */
export class BriefingsHarness {
  readonly briefings = new InMemoryBriefingRepository();
  readonly workflows = new FakeBriefingWorkflows();
  readonly workspaces = new InMemoryWorkspaces({
    workspaces: [
      { id: foundingWorkspaceId, name: 'Good Ground Collective' },
      { id: otherWorkspaceId, name: 'Somewhere else' },
    ],
    members: [foundingWorkspaceId, otherWorkspaceId].flatMap((workspaceId) =>
      [adaId, graceId].map((userId) => ({
        workspaceId,
        userId,
        role: 'member' as const,
        lastUsedAt: null,
        createdAt: fixedNow,
      })),
    ),
  });
  readonly module: BriefingModule;
  readonly workspaceSettings: StoredWorkspaceSettings;
  private app: ZodFastifyInstance | undefined;

  constructor(
    props: {
      configured?: boolean;
      monthlyBudgetUsd?: number;
      timeZone?: string;
    } = {},
  ) {
    const timeZone = props.timeZone ?? 'America/New_York';
    this.workspaceSettings = new StoredWorkspaceSettings({
      repository: new InMemoryWorkspaceSettingsRepository({
        ownerTimeZones: {
          [foundingWorkspaceId]: timeZone,
          [otherWorkspaceId]: timeZone,
        },
      }),
      budgetDefaults: {
        ...testBudgetDefaults,
        briefingMonthlyBudgetMicroUsd:
          (props.monthlyBudgetUsd ?? 1) * 1_000_000,
      },
      briefingModels: testBriefingModels,
    });
    this.module = new BriefingModule({
      briefings: this.briefings,
      workspaceSettings: this.workspaceSettings,
      workspaceTimeZones: new SettingsWorkspaceTimeZoneReader({
        settings: this.workspaceSettings,
      }),
      workflows: this.workflows,
      workspaces: this.workspaces,
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const cookie = headers.get('cookie') ?? '';
          const userId = /session=(?<id>[\w-]+)/u.exec(cookie)?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: cookie.includes('kind=service') ? 'service' : 'user',
                expiresAt: fixedNow,
                workspaceId:
                  /workspace=(?<id>[\w-]+)/u.exec(cookie)?.groups?.['id'] ??
                  null,
              };
        },
      },
      configured: props.configured !== false,
    });
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN), this.module],
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  /** Has the workspace override these settings, and take the default for the rest. */
  async choose(
    workspaceId: string,
    overrides: Partial<WorkspaceSettingOverrides>,
  ): Promise<void> {
    await this.workspaceSettings.put({
      workspaceId,
      overrides: {
        briefingMonthlyBudgetMicroUsd: null,
        summaryMonthlyBudgetMicroUsd: null,
        mentionMonthlyBudgetMicroUsd: null,
        reviewPickMonthlyBudgetMicroUsd: null,
        briefingModel: null,
        briefingHours: null,
        timeZone: null,
        ...overrides,
      },
    });
  }

  static cookie(userId: string, workspaceId: string = foundingWorkspaceId) {
    return { cookie: `session=${userId}; workspace=${workspaceId}` };
  }
}
