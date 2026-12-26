import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { InMemoryBriefingRepository } from '#src/briefing/__tests__/support/in-memory-briefings.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { FakeBriefingWorkflows } from '#src/briefing/__tests__/support/fake-briefing-workflows.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { BriefingSettings } from '#src/platform/definitions/config/app-config.ts';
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

const settings: BriefingSettings = {
  apiKey: 'sk-test',
  model: 'gpt-6-luna',
  prices: {
    inputUsdPerMTok: 0.1,
    cachedInputUsdPerMTok: 0.01,
    outputUsdPerMTok: 0.5,
  },
  monthlyBudgetUsd: 1,
  maxOutputTokens: 4000,
};

/**
 * The briefing module over in-memory runs and an owner in `America/New_York`. Ada and Grace are
 * members of the founding workspace and of `otherWorkspaceId`. A `session=<user id>` cookie signs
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
  private app: ZodFastifyInstance | undefined;

  constructor(
    props: {
      configured?: boolean;
      monthlyBudgetUsd?: number;
      ownerTimeZone?: string;
    } = {},
  ) {
    this.module = new BriefingModule({
      briefings: this.briefings,
      ownerTimeZone: new FixedOwnerTimeZone({
        timeZone: props.ownerTimeZone ?? 'America/New_York',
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
      settings:
        props.configured === false
          ? null
          : { ...settings, monthlyBudgetUsd: props.monthlyBudgetUsd ?? 1 },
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

  static cookie(userId: string, workspaceId: string = foundingWorkspaceId) {
    return { cookie: `session=${userId}; workspace=${workspaceId}` };
  }
}
