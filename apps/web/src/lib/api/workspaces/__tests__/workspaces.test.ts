import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';

const baseUrl = 'https://api.example.test/mc';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

describe('HttpWorkspaces', () => {
  it('lists the person’s workspaces with credentials', async () => {
    const recorder = new RecordingFetch({
      response: () =>
        Response.json({ workspaces: [], activeWorkspaceId: null }),
    });

    await expect(
      new HttpWorkspaces({ baseUrl, fetch: recorder.fetch }).mine(),
    ).resolves.toEqual({ workspaces: [], activeWorkspaceId: null });
    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/workspaces/mine',
    );
    expect(recorder.calls[0]?.init?.credentials).toBe('include');
  });

  it('switches to a workspace', async () => {
    const recorder = new RecordingFetch({
      response: () => new Response(null, { status: 204 }),
    });

    await new HttpWorkspaces({ baseUrl, fetch: recorder.fetch }).switchTo('w2');

    expect(recorder.calls[0]?.url).toBe(
      'https://api.example.test/mc/api/workspaces/active',
    );
    expect(recorder.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ workspaceId: 'w2' }),
    });
  });

  it('rejects a switch to a workspace the person is not in', async () => {
    const recorder = new RecordingFetch({
      response: () => Response.json({ code: 'NOT_FOUND' }, { status: 404 }),
    });

    await expect(
      new HttpWorkspaces({ baseUrl, fetch: recorder.fetch }).switchTo('w3'),
    ).rejects.toBeInstanceOf(MissionControlError);
  });
});
