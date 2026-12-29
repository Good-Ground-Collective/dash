import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import {
  InMemorySummarySettings,
  InMemorySummarySpend,
} from '#src/summaries/__tests__/support/in-memory-summaries.ts';
import {
  type SummarySettingsReport,
  summarySettingsSchema,
} from '#src/summaries/contracts/summary-settings.ts';
import { SummariesModule } from '#src/summaries/module.ts';
import { SpendSummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

class Served {
  readonly settings = new InMemorySummarySettings();
  readonly spend = new InMemorySummarySpend();
  private app: ZodFastifyInstance | undefined;
  private activeWorkspaceId: string = foundingWorkspaceId;
  private readonly members: MemoryMemberRow[] = [adaId, graceId].flatMap(
    (userId) =>
      [foundingWorkspaceId, otherWorkspaceId].map((workspaceId) => ({
        workspaceId,
        userId,
        role: 'member' as const,
        lastUsedAt: null,
        createdAt: fixedNow,
      })),
  );

  private readonly configured: boolean;

  private readonly zones: Record<string, string>;

  constructor(props: { configured: boolean; zones?: Record<string, string> }) {
    this.configured = props.configured;
    this.zones = props.zones ?? {};
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        new SummariesModule({
          settings: this.settings,
          spend: this.spend,
          workspaces: new InMemoryWorkspaces({ members: this.members }),
          workspaceTimeZones: new FixedWorkspaceTimeZones({
            zones: this.zones,
          }),
          budget: this.configured
            ? new SpendSummaryBudget({
                spend: this.spend,
                timeZones: new FixedWorkspaceTimeZones({
                  fallback: 'America/New_York',
                }),
                workspaceSettings:
                  InMemoryWorkspaceSettingsRepository.settings(),
                worstCaseMicroUsd: 400,
              })
            : null,
          workflows: {
            request: async () => undefined,
            registerWorkflows: () => undefined,
            activate: async () => undefined,
          },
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
                    expiresAt: fixedNow,
                    workspaceId: this.activeWorkspaceId,
                  };
            },
          },
        }),
      ],
    }).build();
    return this.app;
  }

  async read(userId = adaId): Promise<SummarySettingsReport> {
    const response = await (
      await this.start()
    ).inject({
      url: '/summaries/settings',
      headers: { cookie: `session=${userId}` },
    });
    expect(response.statusCode).toBe(200);
    return summarySettingsSchema.parse(response.json());
  }

  async choose(enabled: boolean, userId = adaId) {
    return (await this.start()).inject({
      method: 'PUT',
      url: '/summaries/settings',
      headers: { cookie: `session=${userId}` },
      payload: { enabled },
    });
  }

  switchToOtherWorkspace(): void {
    this.activeWorkspaceId = otherWorkspaceId;
  }

  /** Takes everyone out of every workspace, so each session names one its person has left. */
  removeEveryone(): void {
    this.members.length = 0;
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}

const running: Served[] = [];

class Setups {
  static served(props: {
    configured: boolean;
    zones?: Record<string, string>;
  }): Served {
    const served = new Served(props);
    running.push(served);
    return served;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (served) => served.stop()));
  vi.useRealTimers();
});

describe('summary settings routes choice', () => {
  it('needs a signed-in person to read or change them', async () => {
    const served = Setups.served({ configured: true });
    const app = await served.start();

    const read = await app.inject({ url: '/summaries/settings' });
    const change = await app.inject({
      method: 'PUT',
      url: '/summaries/settings',
      payload: { enabled: true },
    });

    expect(read.statusCode).toBe(401);
    expect(change.statusCode).toBe(401);
    expect(change.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('starts off, with the budget untouched and nothing to explain', async () => {
    const served = Setups.served({ configured: true });

    await expect(served.read()).resolves.toEqual({
      configured: true,
      enabled: false,
      budget: { month: '2026-11', spentUsd: 0, capUsd: 5, reached: false },
      stoppedBecause: null,
    });
  });

  it('keeps each person’s own choice', async () => {
    const served = Setups.served({ configured: true });

    const response = await served.choose(true);

    expect(response.statusCode).toBe(200);
    expect(summarySettingsSchema.parse(response.json()).enabled).toBe(true);
    expect((await served.read(adaId)).enabled).toBe(true);
    expect((await served.read(graceId)).enabled).toBe(false);
  });
});

describe('summary settings routes across workspaces', () => {
  it('reports the budget of the caller’s active workspace', async () => {
    const served = Setups.served({ configured: true });
    await served.spend.record({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      status: 'written',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 5_000_000,
      spentAt: new Date('2026-11-20T12:00:00.000Z'),
    });
    served.switchToOtherWorkspace();

    await expect(served.read()).resolves.toMatchObject({
      budget: { spentUsd: 0, capUsd: 5, reached: false },
    });
  });

  it('answers 409, and saves nothing, to a session in a workspace the person has left', async () => {
    const served = Setups.served({ configured: true });
    served.removeEveryone();
    const app = await served.start();

    const read = await app.inject({
      url: '/summaries/settings',
      headers: { cookie: `session=${adaId}` },
    });
    const change = await served.choose(true);

    for (const response of [read, change]) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    }
    await expect(served.settings.enabled({ userId: adaId })).resolves.toBe(
      false,
    );
  });
});

describe('summary settings routes at the budget', () => {
  it('says the month’s budget is used up, and why summaries stopped, once nothing more fits', async () => {
    const served = Setups.served({ configured: true });
    await served.choose(true);
    await served.spend.record({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      status: 'written',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 4_999_700,
      spentAt: new Date('2026-11-20T12:00:00.000Z'),
    });

    await expect(served.read()).resolves.toMatchObject({
      enabled: true,
      budget: { spentUsd: 4.9997, capUsd: 5, reached: true },
      stoppedBecause: 'monthly_budget_used',
    });
  });

  it('does not blame the budget for a person who has summaries off', async () => {
    const served = Setups.served({ configured: true });
    await served.spend.record({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      status: 'failed',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 5_000_000,
      spentAt: new Date('2026-11-20T12:00:00.000Z'),
    });

    await expect(served.read()).resolves.toMatchObject({
      enabled: false,
      budget: { reached: true },
      stoppedBecause: null,
    });
  });

  it('says there is no OpenAI key when a person turns summaries on without one', async () => {
    const served = Setups.served({ configured: false });
    await served.choose(true);

    await expect(served.read()).resolves.toEqual({
      configured: false,
      enabled: true,
      budget: { month: '2026-11', spentUsd: 0, capUsd: 0, reached: false },
      stoppedBecause: 'not_configured',
    });
  });

  it('dates the report by the workspace’s month when there is no OpenAI key', async () => {
    vi.setSystemTime(new Date('2026-11-30T20:00:00.000Z'));
    const served = Setups.served({
      configured: false,
      zones: { [foundingWorkspaceId]: 'Pacific/Auckland' },
    });

    await expect(served.read()).resolves.toMatchObject({
      budget: { month: '2026-12' },
    });
  });
});
