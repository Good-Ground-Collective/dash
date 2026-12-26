import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LiveHarness,
  markerFrame,
  sessionCheckMilliseconds,
  sharedFrame,
} from '#src/live/__tests__/support/live-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: LiveHarness | undefined;

afterEach(async () => {
  vi.useRealTimers();
  await served?.app.close();
  served = undefined;
});

describe('LiveModule', () => {
  it.each([
    ['an API key', true],
    ['no session', false],
  ])('answers 401 to %s', async (_label, withKey) => {
    served = await LiveHarness.start();
    const headers = withKey ? { authorization: `Bearer ${served.apiKey}` } : {};

    const response = await served.open({ headers });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });
});

describe('LiveModule device bearers', () => {
  it('streams to a valid device bearer and answers 401 to an invalid one even with a valid cookie', async () => {
    served = await LiveHarness.start();
    const adaId = served.accounts.personIdOf({ email: 'ada@example.com' });
    served.accounts.deviceTokens.set('dash_device_good', adaId);
    const abort = new AbortController();

    const rejected = await served.open({
      headers: {
        authorization: 'Bearer dash_device_bad',
        cookie: served.cookie,
      },
    });
    const streaming = await served.open({
      headers: { authorization: 'Bearer dash_device_good' },
      signal: abort.signal,
    });
    const opening = await LiveHarness.readThrough(
      streaming.body?.getReader(),
      'retry: 5000',
    );
    abort.abort();

    expect(rejected.status).toBe(401);
    expect(streaming.status).toBe(200);
    expect(opening).toContain('retry: 5000');
  });
});

describe('LiveModule streams', () => {
  it('streams published events to a signed-in person as Server-Sent Events', async () => {
    served = await LiveHarness.start();
    const abort = new AbortController();

    const response = await served.open({
      headers: { cookie: served.cookie },
      signal: abort.signal,
    });
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    const opening = await reader?.read();
    served.liveEvents.publish({
      type: 'heartbeat',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { id: 'one' },
    });
    const event = await reader?.read();
    abort.abort();

    expect(response.headers.get('content-type')).toBe(
      'text/event-stream; charset=utf-8',
    );
    expect(decoder.decode(opening?.value)).toBe('retry: 5000\n\n');
    expect(decoder.decode(event?.value)).toBe(
      'event: heartbeat\ndata: {"id":"one"}\n\n',
    );
  });

  it('ends open streams so the server can close', async () => {
    served = await LiveHarness.start();
    const response = await served.open({ headers: { cookie: served.cookie } });
    const reader = response.body?.getReader();
    await reader?.read();

    await served.app.close();
    const end = await reader?.read();
    served = undefined;

    expect(end?.done).toBe(true);
  });
});

describe('LiveModule audiences', () => {
  it('sends a person event only to that person and a workspace event to its members, without the audience in the frame', async () => {
    served = await LiveHarness.start();
    const adaId = served.accounts.personIdOf({ email: 'ada@example.com' });
    const abort = new AbortController();
    const adaStream = await served.open({
      headers: { cookie: served.cookie },
      signal: abort.signal,
    });
    const linusStream = await served.open({
      headers: { cookie: served.colleagueCookie },
      signal: abort.signal,
    });
    const adaReader = adaStream.body?.getReader();
    const linusReader = linusStream.body?.getReader();
    await adaReader?.read();
    await linusReader?.read();

    served.liveEvents.publish({
      type: 'briefing.ready',
      audience: { kind: 'person', userId: adaId },
      data: { id: 'private' },
    });
    served.liveEvents.publish({
      type: 'objective.updated',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { id: 'shared' },
    });
    const adaFrames = await LiveHarness.readThrough(adaReader, 'shared');
    const linusFrames = await LiveHarness.readThrough(linusReader, 'shared');
    abort.abort();

    expect(adaFrames).toBe(
      'event: briefing.ready\ndata: {"id":"private"}\n\n' +
        'event: objective.updated\ndata: {"id":"shared"}\n\n',
    );
    expect(linusFrames).toBe(
      'event: objective.updated\ndata: {"id":"shared"}\n\n',
    );
  });
});

describe('LiveModule person events that name a workspace', () => {
  it('reaches only the person’s stream opened in that workspace, and none opened in no workspace', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();

    const frames = await served.framesOfPersonEvents(
      ({ adaId, graceId, movedToId }) => [
        { userId: adaId, workspaceId: foundingWorkspaceId, id: 'founding' },
        { userId: adaId, workspaceId: movedToId, id: 'elsewhere' },
        { userId: graceId, workspaceId: foundingWorkspaceId, id: 'withheld' },
      ],
    );

    expect(frames).toEqual([
      LiveHarness.frameOf('founding') + markerFrame,
      LiveHarness.frameOf('elsewhere') + markerFrame,
      markerFrame,
    ]);
  });
});

describe('LiveModule session checks', () => {
  it('keeps a stream open while the person stays signed in', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const response = await served.open({ headers: { cookie: served.cookie } });
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    await reader?.read();

    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds * 3);
    served.liveEvents.publish({
      type: 'heartbeat',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { id: 'two' },
    });
    const event = await reader?.read();
    await reader?.cancel();

    expect(decoder.decode(event?.value)).toBe(
      'event: heartbeat\ndata: {"id":"two"}\n\n',
    );
  });

  it('ends an open stream at the next session check after the person signs out', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const response = await served.open({ headers: { cookie: served.cookie } });
    const reader = response.body?.getReader();
    await reader?.read();

    const signOut = await served.accounts.post({
      path: '/sign-out',
      cookie: served.cookie,
      body: {},
    });
    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds);
    const end = await reader?.read();

    expect(signOut.ok).toBe(true);
    expect(end?.done).toBe(true);
  });
});

const ada = 'ada@example.com';
const grace = 'grace@example.com';

describe('LiveModule workspaces', () => {
  it('writes a workspace event only to the streams opened in that workspace', async () => {
    served = await LiveHarness.start();
    const graceCookie = await served.accounts.memberOfAnotherWorkspace();
    const adaReader = await served.watch(served.cookie);
    const graceReader = await served.watch(graceCookie);

    const graceFrames = await served.framesOfWorkspaceEvent({
      reader: graceReader,
      userId: served.accounts.personIdOf({ email: grace }),
      workspaceId: foundingWorkspaceId,
    });
    const adaFrames = await LiveHarness.readThrough(adaReader, 'shared');
    const [own] = await served.accounts.workspaces.listForPerson({
      userId: served.accounts.personIdOf({ email: grace }),
    });
    const ownFrames = await served.framesOfWorkspaceEvent({
      reader: graceReader,
      userId: served.accounts.personIdOf({ email: grace }),
      workspaceId: own?.id ?? '',
    });
    await Promise.all([adaReader.cancel(), graceReader.cancel()]);

    expect(graceFrames).toBe(markerFrame);
    expect(adaFrames).toBe(sharedFrame);
    expect(ownFrames).toBe(sharedFrame + markerFrame);
  });

  it('keeps a person with no active workspace streaming their own events only', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const cookie = await served.accounts.signIn({
      email: grace,
      inNoWorkspace: true,
    });
    const reader = await served.watch(cookie);

    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds * 3);
    const frames = await served.framesOfWorkspaceEvent({
      reader,
      userId: served.accounts.personIdOf({ email: grace }),
      workspaceId: foundingWorkspaceId,
    });
    await reader.cancel();

    expect(frames).toBe(markerFrame);
  });
});

describe('LiveModule departures', () => {
  it('ends a departed person’s stream at once, and leaves their colleague’s open', async () => {
    served = await LiveHarness.start();
    const userId = served.accounts.personIdOf({ email: ada });
    const adaReader = await served.watch(served.cookie);
    const colleagueReader = await served.watch(served.colleagueCookie);
    served.accounts.workspaces.removeMember({
      userId,
      workspaceId: foundingWorkspaceId,
    });

    await served.membershipChanges.departed({
      workspaceId: foundingWorkspaceId,
      userIds: [userId],
    });
    const ended = await adaReader.read();
    served.liveEvents.publish({
      type: 'objective.updated',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { id: 'shared' },
    });
    const colleagueFrames = await LiveHarness.readThrough(
      colleagueReader,
      'shared',
    );
    await colleagueReader.cancel();

    expect(ended.done).toBe(true);
    expect(colleagueFrames).toBe(sharedFrame);
  });
});

describe('LiveModule workspace session checks', () => {
  it('ends a stream at the next session check after the person switches workspaces', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const reader = await served.watch(served.cookie);

    await served.moveAdaToNewWorkspace();
    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds);

    expect((await reader.read()).done).toBe(true);
  });

  it('ends a stream at the next session check after the membership is removed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const reader = await served.watch(served.cookie);

    served.accounts.workspaces.removeMember({
      userId: served.accounts.personIdOf({ email: ada }),
      workspaceId: foundingWorkspaceId,
    });
    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds);

    expect((await reader.read()).done).toBe(true);
  });

  it('ends a stream opened in no workspace once the person acts in one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    served.accounts.workspaces.removeMember({
      userId: served.accounts.personIdOf({ email: ada }),
      workspaceId: foundingWorkspaceId,
    });
    const reader = await served.watch(served.cookie);

    await served.moveAdaToNewWorkspace();
    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds);

    expect((await reader.read()).done).toBe(true);
  });

  it('ends a stream when the membership can’t be read', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    served = await LiveHarness.start();
    const reader = await served.watch(served.cookie);

    vi.spyOn(served.accounts.workspaces, 'membership').mockRejectedValue(
      new Error('The database is away'),
    );
    await vi.advanceTimersByTimeAsync(sessionCheckMilliseconds);

    expect((await reader.read()).done).toBe(true);
  });
});
