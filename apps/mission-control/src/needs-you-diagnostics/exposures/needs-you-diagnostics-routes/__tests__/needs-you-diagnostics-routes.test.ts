import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { needsYouDiagnosticsSchema } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';
import { NeedsYouDiagnosticsRoutes } from '#src/needs-you-diagnostics/exposures/needs-you-diagnostics-routes/needs-you-diagnostics-routes.ts';
import { DiagnosticsRig } from '#src/needs-you-diagnostics/services/needs-you-diagnostics-report/__tests__/support/diagnostics-rig.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const now = new Date('2026-12-04T12:00:00.000Z');

class Served {
  readonly rig = new DiagnosticsRig();
  private readonly members: MemoryMemberRow[] = [
    {
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: now,
    },
  ];
  private app: ZodFastifyInstance | undefined;
  private activeWorkspaceId: string | null = foundingWorkspaceId;

  async start(): Promise<ZodFastifyInstance> {
    const routes = new NeedsYouDiagnosticsRoutes({
      report: this.rig.report,
      workspaces: new InMemoryWorkspaces({ members: this.members }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const match = /(?<kind>session|principal)=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          );
          return match?.groups === undefined
            ? null
            : {
                principalId: match.groups['id'] ?? '',
                kind: match.groups['kind'] === 'session' ? 'user' : 'service',
                expiresAt: now,
                workspaceId: this.activeWorkspaceId,
              };
        },
      },
    });
    this.app ??= await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [
        {
          plugin: async (app) => {
            routes.register(app);
          },
        },
      ],
    }).build();
    return this.app;
  }

  /** Takes Ada out of the workspace her session names. */
  removeAda(): void {
    this.members.length = 0;
  }

  /** Makes Ada's session name no workspace. */
  leaveWorkspaceUnset(): void {
    this.activeWorkspaceId = null;
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}

const running: Served[] = [];

class Setups {
  static served(): Served {
    const served = new Served();
    running.push(served);
    return served;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (served) => served.stop()));
  vi.useRealTimers();
});

describe('needs you diagnostics route', () => {
  it('needs a signed-in person, not a service account', async () => {
    const app = await Setups.served().start();

    const anonymous = await app.inject({ url: '/needs-you/diagnostics' });
    const service = await app.inject({
      url: '/needs-you/diagnostics',
      headers: { cookie: 'principal=00000000-0000-4000-8000-0000000000b1' },
    });

    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    expect(service.statusCode).toBe(401);
  });

  it('answers what was considered for the signed-in person, newest decision first, in the shape its schema gives', async () => {
    const served = Setups.served();
    await served.rig.judge({
      externalId: 'IC_older',
      verdict: DiagnosticsRig.classified({
        probability: 0.3,
        decidedAt: new Date('2026-12-03T10:00:00.000Z'),
      }),
    });
    await served.rig.judge({
      externalId: 'IC_newer',
      verdict: DiagnosticsRig.classified({
        probability: 0.8,
        decidedAt: new Date('2026-12-04T10:00:00.000Z'),
      }),
    });
    const app = await served.start();

    const response = await app.inject({
      url: '/needs-you/diagnostics',
      headers: { cookie: `session=${ada.userId}` },
    });

    expect(response.statusCode).toBe(200);
    const body = needsYouDiagnosticsSchema.parse(response.json());
    expect(body.windowDays).toBe(7);
    expect(body.mentionThreshold).toBe(0.7);
    expect(body.candidates.map(({ decidedAt }) => decidedAt)).toEqual([
      '2026-12-04T10:00:00.000Z',
      '2026-12-03T10:00:00.000Z',
    ]);
    expect(body.summary.mentions).toEqual({ considered: 2, raised: 1 });
    expect(body.retired).toHaveLength(5);
  });
});

describe('needs you diagnostics route without an active workspace', () => {
  it('answers 409 to a session in a workspace the person has left', async () => {
    const served = Setups.served();
    served.removeAda();

    const response = await (
      await served.start()
    ).inject({
      url: '/needs-you/diagnostics',
      headers: { cookie: `session=${ada.userId}` },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });

  it('answers 409 to a session with no active workspace', async () => {
    const served = Setups.served();
    served.leaveWorkspaceUnset();

    const response = await (
      await served.start()
    ).inject({
      url: '/needs-you/diagnostics',
      headers: { cookie: `session=${ada.userId}` },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });
});

describe('needs you diagnostics route window', () => {
  it('shows a mention decided more than 7 days ago to no one', async () => {
    const served = Setups.served();
    await served.rig.judge({
      externalId: 'IC_old',
      verdict: DiagnosticsRig.classified({
        probability: 0.8,
        decidedAt: new Date('2026-11-26T10:00:00.000Z'),
      }),
    });
    const app = await served.start();

    const response = await app.inject({
      url: '/needs-you/diagnostics',
      headers: { cookie: `session=${ada.userId}` },
    });

    expect(response.json()).toMatchObject({
      candidates: [],
      summary: { mentions: { considered: 0, raised: 0 } },
    });
  });
});
