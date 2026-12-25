import { afterEach, describe, expect, it } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { setupChecklistSchema } from '#src/onboarding/contracts/setup-checklist.ts';
import { OnboardingModule } from '#src/onboarding/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const adaId = '00000000-0000-4000-8000-00000000000a';
const benchId = '00000000-0000-4000-8000-00000000000b';
const webOrigin = 'http://localhost:5173';

const running: ZodFastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (app) => app.close()));
});

const workspaceId = '00000000-0000-4000-8000-0000000000a0';

/** The module behind a fake session: `session=<id>` signs Ada in, `service=<id>` a service principal. Ada is in one workspace, and `workspace=<id>` puts her session in another. */
class ChecklistServer {
  static async start(props: {
    connected: boolean;
    asked?: string[];
  }): Promise<ZodFastifyInstance> {
    const module = new OnboardingModule({
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const cookie = headers.get('cookie') ?? '';
          const found = /(?<kind>session|service)=(?<id>[\w-]+)/u.exec(
            cookie,
          )?.groups;
          if (found?.['id'] === undefined) return null;
          return {
            principalId: found['id'],
            kind: found['kind'] === 'service' ? 'service' : 'user',
            expiresAt: new Date(Date.now() + 60_000),
            workspaceId:
              /workspace=(?<id>[\w-]+)/u.exec(cookie)?.groups?.['id'] ??
              workspaceId,
          };
        },
      },
      workspaces: {
        membership: async (member) =>
          member.userId === adaId && member.workspaceId === workspaceId
            ? { ...member, role: 'member', lastUsedAt: null }
            : null,
      },
      connections: {
        exists: async (query) => {
          props.asked?.push(query.workspaceId);
          return props.connected;
        },
      },
      initiatives: { anyInitiative: async () => false },
    });

    const app = await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [module],
    }).build();
    running.push(app);
    return app;
  }
}

describe('GET /onboarding/checklist', () => {
  it('asks whether the active workspace is connected', async () => {
    const asked: string[] = [];
    const app = await ChecklistServer.start({ connected: true, asked });

    await app.inject({
      url: '/onboarding/checklist',
      headers: { cookie: `session=${adaId}` },
    });

    expect(asked).toEqual([workspaceId]);
  });

  it('answers 409 to a session naming a workspace the person is not in', async () => {
    const app = await ChecklistServer.start({ connected: true });

    const response = await app.inject({
      url: '/onboarding/checklist',
      headers: { cookie: `session=${adaId}; workspace=${benchId}` },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });

  it('answers each item’s status for the signed-in person', async () => {
    const app = await ChecklistServer.start({ connected: false });

    const response = await app.inject({
      url: '/onboarding/checklist',
      headers: { cookie: `session=${adaId}` },
    });

    expect(response.statusCode).toBe(200);
    expect(setupChecklistSchema.parse(response.json())).toEqual({
      items: [
        { id: 'connectGitHub', done: false },
        { id: 'createInitiative', done: false },
      ],
    });
  });

  it('refuses a visitor who isn’t signed in', async () => {
    const app = await ChecklistServer.start({ connected: true });

    const response = await app.inject({ url: '/onboarding/checklist' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('refuses a service principal', async () => {
    const app = await ChecklistServer.start({ connected: true });

    const response = await app.inject({
      url: '/onboarding/checklist',
      headers: { cookie: `service=${benchId}` },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });
});
