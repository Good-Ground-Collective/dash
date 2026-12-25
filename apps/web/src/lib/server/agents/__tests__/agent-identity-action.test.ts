import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import { MissionControlAgentIdentityAction } from '#lib/server/agents/agent-identity-action.ts';
import type { AgentProfileActionEvent } from '#lib/server/agents/agent-profiles-action.ts';

const agentId = 'a0000000-0000-4000-8000-000000000001';

const profile = {
  id: agentId,
  name: 'Reviewer',
  persona: '',
  personaEnabled: true,
  plugins: [],
  benches: [],
  githubApp: null,
  archivedAt: null,
};

const fields = {
  appId: ' 1234 ',
  slug: 'reviewer',
  installationId: '5678',
  privateKey: '-----BEGIN FAKE KEY-----\r\nsynthetic\r\n-----END FAKE KEY-----',
};

const postPropsSchema = z.object({
  fields: z.record(z.string(), z.string()).default({}),
  answer: z.instanceof(Response).optional(),
});

/** One form post, with Mission Control answering it with `answer`. */
class Post {
  readonly sent: { method: string; url: string; body: unknown }[] = [];

  private readonly props: z.output<typeof postPropsSchema>;

  constructor(props: z.input<typeof postPropsSchema> = {}) {
    this.props = postPropsSchema.parse(props);
  }

  get event(): AgentProfileActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.props.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: agentId },
      request: new Request('http://localhost/?/change', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const body = jsonTextSchema.safeParse(init?.body);
        this.sent.push({
          method: init?.method ?? 'GET',
          url: String(input),
          body: body.success ? body.data : null,
        });
        return this.props.answer ?? Response.json(profile);
      },
    };
  }
}

const action = new MissionControlAgentIdentityAction({
  apiBaseUrl: 'https://api.example.test',
});

const appUrl = `https://api.example.test/api/agent-profiles/${agentId}/github-app`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('connecting a GitHub App', () => {
  it('sends the fields, with the key’s line endings as Unix ones', async () => {
    const post = new Post({ fields });

    await action.connectGithubApp(post.event);

    expect(post.sent).toEqual([
      {
        method: 'PUT',
        url: appUrl,
        body: {
          appId: '1234',
          slug: 'reviewer',
          installationId: '5678',
          privateKey:
            '-----BEGIN FAKE KEY-----\nsynthetic\n-----END FAKE KEY-----',
        },
      },
    ]);
  });

  it('answers a refused App with its reason and missing permissions, never the key', async () => {
    const missing = [{ permission: 'issues', access: 'write' }];
    const post = new Post({
      fields,
      answer: Response.json(
        {
          code: 'GITHUB_APP_REJECTED',
          reason: 'missing_permissions',
          missing,
        },
        { status: 422 },
      ),
    });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({
      status: 422,
      data: {
        identity: {
          intent: 'connect',
          message: 'Missing permissions',
          missingPermissions: missing,
        },
      },
    });
    expect(JSON.stringify(reply)).not.toContain('synthetic');
  });
});

describe('a GitHub App GitHub refuses', () => {
  it.each([
    ['key_mismatch', 'Key doesn’t match this App'],
    ['installation_not_found', 'Installation not found'],
    ['suspended', 'Installation suspended'],
  ])('words a %s refusal', async (reason, message) => {
    const post = new Post({
      fields,
      answer: Response.json(
        { code: 'GITHUB_APP_REJECTED', reason, missing: [] },
        { status: 422 },
      ),
    });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({
      status: 422,
      data: { identity: { message } },
    });
  });

  it('still reads as a refusal for a reason Dash doesn’t know', async () => {
    const missing = [{ permission: 'issues', access: 'write' }];
    const post = new Post({
      fields,
      answer: Response.json(
        { code: 'GITHUB_APP_REJECTED', reason: 'something_new', missing },
        { status: 422 },
      ),
    });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({
      status: 422,
      data: {
        identity: {
          message: 'GitHub refused this App',
          missingPermissions: missing,
        },
      },
    });
  });

  it('still reads as a refusal when the rest of the answer is unreadable', async () => {
    const post = new Post({
      fields,
      answer: Response.json({ code: 'GITHUB_APP_REJECTED' }, { status: 422 }),
    });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({
      status: 422,
      data: {
        identity: {
          message: 'GitHub refused this App',
          missingPermissions: [],
        },
      },
    });
  });
});

describe('a GitHub App that can’t be connected', () => {
  it.each([
    [503, 'AGENT_IDENTITY_UNAVAILABLE', 'off on this server'],
    [502, 'GITHUB_UNREACHABLE', 'GitHub couldn’t check'],
    [403, 'WORKSPACE_PERMISSION_DENIED', 'permission to manage connections'],
    [409, 'NO_ACTIVE_WORKSPACE', 'No active workspace'],
  ])('explains a %i %s', async (status, code, words) => {
    const post = new Post({
      fields,
      answer: Response.json({ code }, { status }),
    });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({
      status,
      data: { identity: { message: expect.stringContaining(words) } },
    });
  });

  it('asks nothing of Mission Control when a field is empty', async () => {
    const post = new Post({ fields: { ...fields, privateKey: '  ' } });

    const reply = await action.connectGithubApp(post.event);

    expect(reply).toMatchObject({ status: 400 });
    expect(post.sent).toEqual([]);
  });
});

describe('disconnecting a GitHub App', () => {
  it('deletes it', async () => {
    const post = new Post();

    const reply = await action.disconnectGithubApp(post.event);

    expect(post.sent).toMatchObject([{ method: 'DELETE', url: appUrl }]);
    expect(reply).toMatchObject({
      identity: { intent: 'disconnect', message: null },
    });
  });
});
