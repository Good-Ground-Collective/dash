import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import type { ObjectivesFilter } from '#lib/api/objectives-contracts.ts';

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

const overlay = {
  id: 'E_1',
  parked: false,
  manualProgress: 40,
  priority: null,
  dueDate: null,
};

describe('HttpObjectives', () => {
  it('lists objectives with the statuses asked for, under the base path', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ connections: [], initiatives: [] }),
    });
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await expect(
      client.list({ statuses: ['active', 'parked'] }),
    ).resolves.toEqual({ connections: [], initiatives: [] });
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/objectives?status=active%2Cparked',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('patches the overlay with the change as JSON', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(overlay),
    });
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    await expect(
      client.editOverlay({ id: 'E_1', changes: { manualProgress: 40 } }),
    ).resolves.toEqual(overlay);
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/objectives/E_1/overlay',
    );
    expect(recording.calls[0]?.init?.method).toBe('PATCH');
    expect(recording.calls[0]?.init?.body).toBe('{"manualProgress":40}');
  });

  it('rejects with Mission Control’s code', async () => {
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'TRACKER_OWNS_FIELD' }, { status: 409 }),
      }).fetch,
    });

    const failure = client.editOverlay({
      id: 'E_1',
      changes: { priority: 'P1' },
    });

    await expect(failure).rejects.toBeInstanceOf(MissionControlError);
    await expect(failure).rejects.toMatchObject({
      status: 409,
      code: 'TRACKER_OWNS_FIELD',
    });
  });
});

describe('HttpObjectives filter', () => {
  it('reads and saves the filter at the settings path', async () => {
    const chosen: ObjectivesFilter = {
      show: ['done'],
      priority: [],
      due: ['week'],
      source: [],
    };
    const recording = new RecordingFetch({
      response: () => Response.json(chosen),
    });
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await expect(client.filter()).resolves.toEqual(chosen);
    await expect(client.saveFilter({ filter: chosen })).resolves.toEqual(
      chosen,
    );

    expect(recording.calls.map(({ url }) => url)).toEqual([
      'https://api.example.test/mc/objectives/settings',
      'https://api.example.test/mc/objectives/settings',
    ]);
    expect(recording.calls[1]?.init?.method).toBe('PUT');
    expect(recording.calls[1]?.init?.body).toBe(JSON.stringify(chosen));
  });
});

describe('HttpObjectives activity', () => {
  it('reads an objective’s activity from its own path, with dates as dates', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json({
          artifacts: [
            {
              artifactId: '10000000-0000-4000-8000-000000000001',
              title: 'Settings page',
              kind: 'html',
              agent: 'juniper',
              ticket: {
                label: 'acme/app#11',
                url: 'https://github.com/acme/app/issues/11',
              },
              version: 2,
              openComments: 1,
              thumbnailUrl: null,
              variantKey: 'a',
              widths: ['compact', 'wide'],
              questionId: null,
              updatedAt: '2026-12-05T10:00:00.000Z',
            },
          ],
          waiting: [],
        }),
    });
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const activity = await client.activity({ id: 'PVT 1' });

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/objectives/PVT%201/activity',
    );
    expect(activity.artifacts[0]?.updatedAt).toEqual(
      new Date('2026-12-05T10:00:00Z'),
    );
  });
});

describe('HttpObjectives detail', () => {
  it('reads an objective’s description and Engineer from its own path', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json({
          description: '## Goal\n\nShip it.',
          engineer: {
            name: 'Ada',
            avatarUrl: 'https://avatars.example.test/ada.png',
            source: 'jira-idea',
            inherited: true,
          },
        }),
    });
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

    const detail = await client.detail({ id: 'PVT 1' });

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/objectives/PVT%201/detail',
    );
    expect(detail.engineer?.inherited).toBe(true);
    expect(detail.description).toBe('## Goal\n\nShip it.');
  });

  it('rejects with the code Mission Control answered for an unknown objective', async () => {
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json(
            { code: 'OBJECTIVE_NOT_FOUND', message: 'No objective' },
            { status: 404 },
          ),
      }).fetch,
    });

    await expect(client.detail({ id: 'nope' })).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
  });
});

describe('HttpObjectives activity of later kinds', () => {
  it('still parses an artifact of a kind it was not written for, as a non-document', async () => {
    const client = new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({
            artifacts: [
              {
                artifactId: '10000000-0000-4000-8000-000000000001',
                title: 'Settings page',
                kind: 'video',
                agent: 'juniper',
                ticket: {
                  label: 'acme/app#11',
                  url: 'https://github.com/acme/app/issues/11',
                },
                version: 2,
                openComments: 0,
                thumbnailUrl: null,
                variantKey: 'a',
                widths: ['compact', 'wide'],
                questionId: null,
                updatedAt: '2026-12-05T10:00:00.000Z',
              },
            ],
            waiting: [],
          }),
      }).fetch,
    });

    const activity = await client.activity({ id: 'PVT 1' });

    expect(activity.artifacts).toHaveLength(1);
    expect(activity.artifacts[0]?.kind).toBe('html');
  });
});

describe('HttpObjectives notes', () => {
  const noteId = '30000000-0000-4000-8000-000000000001';
  const client = (recording: RecordingFetch) =>
    new HttpObjectives({
      baseUrl: 'https://api.example.test',
      fetch: recording.fetch,
    });

  it('reads an objective’s notes from its own path', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json({
          scope: { repository: 'acme/app', kind: 'epic', id: '41' },
          notes: [],
          readAt: '2026-12-05T10:00:00.000Z',
        }),
    });

    await expect(client(recording).notes({ id: 'E_1' })).resolves.toEqual({
      scope: { repository: 'acme/app', kind: 'epic', id: '41' },
      notes: [],
      readAt: '2026-12-05T10:00:00.000Z',
    });
    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/objectives/E_1/notes',
    );
  });

  it('posts that the notes were seen and takes an answer with no body', async () => {
    const recording = new RecordingFetch({
      response: () => new Response(null, { status: 204 }),
    });

    await client(recording).markNotesSeen({
      id: 'E_1',
      readAt: '2026-12-05T10:00:00.000Z',
    });

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/objectives/E_1/notes/seen',
    );
    expect(recording.calls[0]?.init?.method).toBe('POST');
    expect(recording.calls[0]?.init?.body).toBe(
      JSON.stringify({ readAt: '2026-12-05T10:00:00.000Z' }),
    );
  });

  it('deletes a note at its address and rejects with Mission Control’s code when it is gone', async () => {
    const recording = new RecordingFetch({
      response: () =>
        Response.json({ code: 'MISSION_NOTE_NOT_FOUND' }, { status: 404 }),
    });

    await expect(
      client(recording).deleteNote({ id: 'E_1', noteId }),
    ).rejects.toMatchObject({ status: 404, code: 'MISSION_NOTE_NOT_FOUND' });
    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/objectives/E_1/notes/${noteId}`,
    );
    expect(recording.calls[0]?.init?.method).toBe('DELETE');
  });
});
