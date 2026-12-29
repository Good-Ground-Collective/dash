import { z } from 'zod';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { ClassificationRig } from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { MentionRoutes } from '#src/mentions/exposures/mention-routes/mention-routes.ts';
import { SpendMentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

export const graceId = '00000000-0000-4000-8000-0000000000a2';

const elsewhere = '00000000-0000-4000-8000-0000000000b0';

const servedMentionRoutesPropsSchema = z.object({ configured: z.boolean() });

/** The mention routes over the in-memory rig, where Ada and Grace are members of the founding workspace and a session starts in it. */
export class ServedMentionRoutes {
  readonly rig = new ClassificationRig();
  spentMicroUsd = 0;
  private readonly members: MemoryMemberRow[] = [ada.userId, graceId].map(
    (userId) => ({
      workspaceId: foundingWorkspaceId,
      userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: fixedNow,
    }),
  );
  private activeWorkspaceId: string = foundingWorkspaceId;
  private app: ZodFastifyInstance | undefined;

  private readonly props: z.output<typeof servedMentionRoutesPropsSchema>;

  constructor(props: z.input<typeof servedMentionRoutesPropsSchema>) {
    this.props = servedMentionRoutesPropsSchema.parse(props);
  }

  async start(): Promise<ZodFastifyInstance> {
    const ownerTimeZone = new FixedOwnerTimeZone({ timeZone: 'UTC' });
    const routes = new MentionRoutes({
      review: this.rig.review,
      budget: this.props.configured
        ? new SpendMentionBudget({
            spend: {
              spentSince: async ({ workspaceId }) =>
                workspaceId === foundingWorkspaceId ? this.spentMicroUsd : 0,
            },
            timeZones: new FixedWorkspaceTimeZones({}),
            workspaceSettings: InMemoryWorkspaceSettingsRepository.settings({
              mentionMonthlyBudgetMicroUsd: 1_000,
            }),
            worstCaseMicroUsd: 100,
          })
        : null,
      ownerTimeZone,
      workspaces: new InMemoryWorkspaces({ members: this.members }),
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
    });
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        {
          plugin: async (app) => {
            routes.register(app);
          },
        },
      ],
    }).build();
    return this.app;
  }

  /** Moves Ada into a second workspace, and her session with her. */
  switchAdaToAnotherWorkspace(): void {
    this.members.push({
      workspaceId: elsewhere,
      userId: ada.userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: fixedNow,
    });
    this.activeWorkspaceId = elsewhere;
  }

  /** Takes everyone out of every workspace, so each session names one its person has left. */
  removeEveryone(): void {
    this.members.length = 0;
  }

  async get(url: string, userId: string = ada.userId) {
    return (await this.start()).inject({
      url,
      headers: { cookie: `session=${userId}` },
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}
