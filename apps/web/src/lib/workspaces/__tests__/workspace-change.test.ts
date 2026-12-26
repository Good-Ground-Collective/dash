import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
import { SettingsWorkspaceChange } from '#lib/workspaces/workspace-change.ts';

const workspaceId = 'w1';

const answeringPropsSchema = z.object({
  answer: z.custom<() => Response>((value) => value instanceof Function),
});

class Answering {
  readonly requests: { method: string; url: string; body: string | null }[] =
    [];

  private readonly answer: () => Response;

  constructor(props: z.input<typeof answeringPropsSchema>) {
    this.answer = answeringPropsSchema.parse(props).answer;
  }

  change(): SettingsWorkspaceChange {
    return new SettingsWorkspaceChange({
      workspaces: new HttpWorkspaceAdministration({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.requests.push({
            method: init?.method ?? 'GET',
            url: String(input),
            body: init?.body?.toString() ?? null,
          });
          return this.answer();
        },
      }),
    });
  }

  static refused(status: number, code: string): Answering {
    return new Answering({
      answer: () => Response.json({ code }, { status }),
    });
  }

  static done(): Answering {
    return new Answering({
      answer: () => new Response(null, { status: 204 }),
    });
  }
}

describe('SettingsWorkspaceChange requests', () => {
  it('asks Mission Control for each change', async () => {
    const answering = new Answering({
      answer: () =>
        Response.json({
          id: workspaceId,
          name: 'Engines',
          userId: 'u2',
          role: 'owner',
        }),
    });
    const changes = answering.change();

    await changes.rename({ workspaceId, name: 'Engines' });
    await changes.changeRole({ workspaceId, userId: 'u2', role: 'owner' });
    await changes.removeMember({ workspaceId, userId: 'u2' });
    await changes.leave({ workspaceId });
    await changes.delete({ workspaceId });

    const base = 'https://api.example.test/api/workspaces/w1';
    expect(answering.requests).toEqual([
      { method: 'PATCH', url: base, body: '{"name":"Engines"}' },
      { method: 'PATCH', url: `${base}/members/u2`, body: '{"role":"owner"}' },
      { method: 'DELETE', url: `${base}/members/u2`, body: null },
      { method: 'POST', url: `${base}/leave`, body: null },
      { method: 'DELETE', url: base, body: null },
    ]);
  });
});

describe('SettingsWorkspaceChange outcomes', () => {
  it('answers done for an accepted change', async () => {
    await expect(
      Answering.done().change().leave({ workspaceId }),
    ).resolves.toEqual({ kind: 'done' });
  });

  it('says what the last owner can’t do', async () => {
    const changes = Answering.refused(409, 'WORKSPACE_LAST_OWNER').change();

    await expect(changes.leave({ workspaceId })).resolves.toEqual({
      kind: 'failed',
      message: 'The last owner can’t leave',
    });
    await expect(
      changes.removeMember({ workspaceId, userId: 'u1' }),
    ).resolves.toEqual({
      kind: 'failed',
      message: 'The last owner can’t be removed',
    });
    await expect(
      changes.changeRole({ workspaceId, userId: 'u1', role: 'member' }),
    ).resolves.toEqual({
      kind: 'failed',
      message: 'The last owner can’t be demoted',
    });
  });

  it('asks for a passkey when the sign-in isn’t fresh', async () => {
    await expect(
      Answering.refused(403, 'SESSION_NOT_FRESH')
        .change()
        .delete({ workspaceId }),
    ).resolves.toEqual({ kind: 'not-fresh' });
  });

  it.each([
    [403, 'WORKSPACE_PERMISSION_DENIED', 'You can’t do that'],
    [404, 'WORKSPACE_MEMBER_NOT_FOUND', 'That person is no longer a member'],
    [404, 'WORKSPACE_NOT_FOUND', 'That workspace is gone'],
    [401, 'WORKSPACE_SIGN_IN_REQUIRED', null],
  ])('loads the page again after %i %s', async (status, code, message) => {
    await expect(
      Answering.refused(status, code)
        .change()
        .removeMember({ workspaceId, userId: 'u2' }),
    ).resolves.toEqual({ kind: 'stale', message });
  });

  it('says a change failed when Mission Control gave no reason it knows', async () => {
    await expect(
      Answering.refused(500, 'UNKNOWN')
        .change()
        .rename({ workspaceId, name: 'Engines' }),
    ).resolves.toEqual({
      kind: 'failed',
      message: 'Couldn’t rename the workspace',
    });
  });
});
