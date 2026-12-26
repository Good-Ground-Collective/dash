import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ObjectiveNotesHarness } from '#src/memory/__tests__/support/objective-notes-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: ObjectiveNotesHarness;

beforeEach(async () => {
  served = await ObjectiveNotesHarness.start();
  await served.trackEpic();
});

afterEach(async () => {
  vi.useRealTimers();
  await served.stop();
});

const widgetsEpic = {
  repository: 'example/widgets',
  kind: 'epic',
  id: '979',
} as const;

describe('POST /objectives/:id/notes/seen', () => {
  it('answers 204, marks the notes seen and announces it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    await served.marks.recordResume({
      key: {
        workspaceId: foundingWorkspaceId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '979',
      },
      at: new Date('2026-12-05T09:00:00Z'),
    });
    await served.seed('decision', {
      writtenAt: new Date('2026-12-05T09:30:00Z'),
    });
    const before = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });
    expect(before.body).toMatchObject({ notes: [{ isNew: true }] });

    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
    });
    const after = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });

    expect(response).toEqual({ statusCode: 204, body: null });
    expect(after.body).toMatchObject({ notes: [{ isNew: false }] });
    expect(served.eventsOf('mission.notes-changed')).toEqual([
      {
        type: 'mission.notes-changed',
        audience: {
          kind: 'person',
          userId: served.ownerId(),
          workspaceId: foundingWorkspaceId,
        },
        data: widgetsEpic,
      },
    ]);
  });
});

describe('POST /objectives/:id/notes/seen read time', () => {
  it('leaves a note received after the read new, and answers the read time with the notes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    await served.marks.recordResume({
      key: {
        workspaceId: foundingWorkspaceId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '979',
      },
      at: new Date('2026-12-05T09:00:00Z'),
    });
    await served.seed('decision', {
      writtenAt: new Date('2026-12-05T09:30:00Z'),
    });
    const read = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });
    expect(read.body).toMatchObject({ readAt: '2026-12-05T10:00:00.000Z' });
    vi.setSystemTime(new Date('2026-12-05T10:05:00Z'));
    await served.seed('observation', {
      writtenAt: new Date('2026-12-05T10:04:00Z'),
    });

    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
    });
    const after = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });

    expect(response.statusCode).toBe(204);
    expect(after.body).toMatchObject({
      notes: [
        { kind: 'observation', isNew: true },
        { kind: 'decision', isNew: false },
      ],
    });
  });
});

describe('POST /objectives/:id/notes/seen with an older read time', () => {
  it('does not move a later sighting back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    await served.marks.recordResume({
      key: {
        workspaceId: foundingWorkspaceId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '979',
      },
      at: new Date('2026-12-05T09:00:00Z'),
    });
    await served.seed('decision', {
      writtenAt: new Date('2026-12-05T09:30:00Z'),
    });
    await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
    });

    await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T09:10:00.000Z' },
    });
    const after = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });

    expect(after.body).toMatchObject({ notes: [{ isNew: false }] });
  });
});

describe('POST /objectives/:id/notes/seen refusals', () => {
  it('answers 400 for a malformed read time', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: 'yesterday' },
    });

    expect(response.statusCode).toBe(400);
  });

  it('answers 400 without a read time', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
    });

    expect(response.statusCode).toBe(400);
  });

  it('answers 401 without a session', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 403 from an origin that is not Dash’s', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('answers 404 for an objective the person has not got', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/unknownNode/notes/seen',
      payload: { readAt: '2026-12-05T10:00:00.000Z' },
    });

    expect(response.statusCode).toBe(404);
    expect(served.eventsOf('mission.notes-changed')).toEqual([]);
  });
});
