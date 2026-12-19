import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ObjectiveNotesHarness } from '#src/memory/__tests__/support/objective-notes-harness.ts';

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

describe('GET /objectives/:id/notes', () => {
  it('answers the scope and every note newest first', async () => {
    const earlier = await served.seed('decision', {
      writtenAt: new Date('2026-12-05T09:00:00Z'),
    });
    const later = await served.seed('problem', {
      writtenAt: new Date('2026-12-05T11:00:00Z'),
    });

    const response = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      scope: widgetsEpic,
      notes: [
        { noteId: later.id, kind: 'problem', isNew: false, replacedBy: null },
        { noteId: earlier.id, kind: 'decision', isNew: false },
      ],
    });
  });

  it('answers 401 without a session', async () => {
    const response = await served.request({
      method: 'GET',
      url: '/objectives/epicNode/notes',
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 404 for an objective the person has not got', async () => {
    const response = await served.request({
      method: 'GET',
      url: '/objectives/unknownNode/notes',
    });

    expect(response.statusCode).toBe(404);
  });

  it('answers 404 for the objective of another person', async () => {
    await served.accounts.signIn({ email: 'grace@example.com' });
    await served.trackEpic({
      nodeId: 'graceNode',
      connectedBy: served.accounts.personIdOf({ email: 'grace@example.com' }),
    });

    const response = await served.request({
      method: 'GET',
      url: '/objectives/graceNode/notes',
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('PATCH /objectives/:id/notes/:noteId', () => {
  it('changes the sent fields, sets editedAt, keeps the author and announces it', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { choice: 'On disk' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      noteId: note.id,
      scope: widgetsEpic,
      question: 'Which store?',
      choice: 'On disk',
      author: note.author,
      editedAt: expect.any(String),
    });
    expect(served.eventsOf('mission.notes-changed')).toEqual([
      {
        type: 'mission.notes-changed',
        audience: { kind: 'person', userId: served.ownerId() },
        data: widgetsEpic,
      },
    ]);
  });
});

describe('PATCH /objectives/:id/notes/:noteId refusals', () => {
  it('answers 400 for a field its kind does not keep', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { whatBroke: 'Nothing' },
    });

    expect(response.statusCode).toBe(400);
    expect(served.eventsOf('mission.notes-changed')).toEqual([]);
  });

  it('answers 400 for a text field over 500 characters', async () => {
    const note = await served.seed('observation');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { note: 'n'.repeat(501) },
    });

    expect(response.statusCode).toBe(400);
  });

  it('answers 400 for an empty change', async () => {
    const note = await served.seed('handoff');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: {},
    });

    expect(response.statusCode).toBe(400);
  });

  it('answers 401 without a session', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { choice: 'On disk' },
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 403 from an origin that is not Dash’s', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { choice: 'On disk' },
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('PATCH /objectives/:id/notes/:noteId not found', () => {
  it('answers 404 for a note of another person', async () => {
    const note = await served.seed('decision', {
      ownerUserId: '00000000-0000-4000-8000-0000000000e1',
    });

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { choice: 'On disk' },
    });

    expect(response.statusCode).toBe(404);
  });

  it('answers 404 for a note filed under another objective', async () => {
    const note = await served.seed('decision', { scopeId: '980' });

    const response = await served.request({
      method: 'PATCH',
      url: `/objectives/epicNode/notes/${note.id}`,
      payload: { choice: 'On disk' },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('DELETE /objectives/:id/notes/:noteId', () => {
  it('answers 204, brings back the replaced note and announces it', async () => {
    const earlier = await served.seed('decision');
    const later = await served.seed('decision', { replaces: earlier.id });

    const response = await served.request({
      method: 'DELETE',
      url: `/objectives/epicNode/notes/${later.id}`,
    });

    expect(response).toEqual({ statusCode: 204, body: null });
    expect(
      await served.notes.find({
        ownerUserId: served.ownerId(),
        id: earlier.id,
      }),
    ).toMatchObject({ replacedBy: null });
    expect(served.eventsOf('mission.notes-changed')).toHaveLength(1);
  });

  it('answers 401 without a session', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'DELETE',
      url: `/objectives/epicNode/notes/${note.id}`,
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
    expect(served.notes.size()).toBe(1);
  });

  it('answers 403 from an origin that is not Dash’s', async () => {
    const note = await served.seed('decision');

    const response = await served.request({
      method: 'DELETE',
      url: `/objectives/epicNode/notes/${note.id}`,
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(served.notes.size()).toBe(1);
  });

  it('answers 404 for a note the person has not got', async () => {
    const response = await served.request({
      method: 'DELETE',
      url: '/objectives/epicNode/notes/00000000-0000-4000-8000-000000000999',
    });

    expect(response.statusCode).toBe(404);
    expect(served.eventsOf('mission.notes-changed')).toEqual([]);
  });
});

describe('POST /objectives/:id/notes/seen', () => {
  it('answers 204, marks the notes seen and announces it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    await served.marks.recordResume({
      key: {
        ownerUserId: served.ownerId(),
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
        audience: { kind: 'person', userId: served.ownerId() },
        data: widgetsEpic,
      },
    ]);
  });
});

describe('POST /objectives/:id/notes/seen refusals', () => {
  it('answers 401 without a session', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 403 from an origin that is not Dash’s', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('answers 404 for an objective the person has not got', async () => {
    const response = await served.request({
      method: 'POST',
      url: '/objectives/unknownNode/notes/seen',
    });

    expect(response.statusCode).toBe(404);
    expect(served.eventsOf('mission.notes-changed')).toEqual([]);
  });
});
