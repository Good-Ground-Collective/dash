import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { AgentLinkFiller } from '#src/services/tool-server/agent-link-filler.js';

const sessionId = 'hook-session';

const folder = {
  name: 'checkout',
  branch: 'feat/layout',
  remote: 'git@github.com:acme/settings.git',
};

const mission: MissionScopeRecord = {
  sessionId,
  harness: 'claude-code',
  kind: 'epic',
  id: '978',
  cwd: '/work/settings',
  repository: 'acme/tracker',
  startedAt: '2026-12-05T10:00:00.000Z',
};

let scratch: ToolServerScratch;
let store: FileMissionScopeStore;
let filler: AgentLinkFiller;

beforeEach(() => {
  scratch = new ToolServerScratch();
  store = new FileMissionScopeStore({ config: scratch.state.config });
  filler = new AgentLinkFiller({ missions: store, log: scratch.log });
});

afterEach(async () => {
  await scratch.remove();
});

describe('AgentLinkFiller linking to the folder', () => {
  it('adds the repository and branch of the folder under the links the agent gave', async () => {
    const cwd = await scratch.repository(folder);

    const links = await filler.fill({
      sessionId,
      cwd,
      given: { ticket: '#12', branch: 'feat/other' },
    });

    expect(links).toEqual({
      repository: 'acme/settings',
      branch: 'feat/other',
      ticket: '#12',
    });
  });

  it('does not put the folder’s branch on a different repository the agent named', async () => {
    const cwd = await scratch.repository(folder);

    const links = await filler.fill({
      sessionId,
      cwd,
      given: { repository: 'acme/other', ticket: '#12' },
    });

    expect(links).toEqual({ repository: 'acme/other', ticket: '#12' });
  });

  it('gives nothing when the agent gave none and the folder is not in a repository', async () => {
    expect(
      await filler.fill({
        sessionId,
        cwd: scratch.state.directory,
        given: undefined,
      }),
    ).toBeUndefined();
    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toBeUndefined();
  });
});

describe('AgentLinkFiller linking to the mission', () => {
  it('adds the epic of an epic mission, with a bare number qualified by the mission’s repository', async () => {
    await store.record(mission);

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toEqual({ epic: 'acme/tracker#978' });
  });

  it('adds the initiative of an initiative mission as owner/projects/N', async () => {
    await store.record({ ...mission, kind: 'initiative', id: '4' });

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toEqual({ initiative: 'acme/projects/4' });
  });

  it('uses the mission’s ID as it is when it names no repository', async () => {
    const { repository: _unknown, ...withoutRepository } = mission;
    await store.record(withoutRepository);

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toEqual({ epic: '978' });
  });

  it.each([
    'acme/other#12',
    'ticket-12',
    '12a',
    '#12',
    'https://example.com/12',
  ])(
    'uses the mission’s ID %s as it is, even with a repository recorded',
    async (id) => {
      await store.record({ ...mission, id });

      expect(
        await filler.fill({ sessionId, cwd: undefined, given: undefined }),
      ).toEqual({ epic: id });
    },
  );
});

describe('AgentLinkFiller combining the mission with other links', () => {
  it('keeps the epic and initiative the agent gave', async () => {
    await store.record(mission);

    expect(
      await filler.fill({
        sessionId,
        cwd: undefined,
        given: { epic: 'acme/chosen#1', initiative: 'acme/chosen#2' },
      }),
    ).toEqual({ epic: 'acme/chosen#1', initiative: 'acme/chosen#2' });
  });

  it('adds the mission’s link beside an initiative the agent gave', async () => {
    await store.record(mission);

    expect(
      await filler.fill({
        sessionId,
        cwd: undefined,
        given: { initiative: 'acme/chosen#2' },
      }),
    ).toEqual({ epic: 'acme/tracker#978', initiative: 'acme/chosen#2' });
  });

  it('reads the record of the session the question is filed under', async () => {
    await store.record({ ...mission, sessionId: 'another-session' });

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toBeUndefined();
  });

  it('adds the mission’s link beside the folder’s repository and branch', async () => {
    await store.record(mission);
    const cwd = await scratch.repository(folder);

    expect(
      await filler.fill({ sessionId, cwd, given: { ticket: '#12' } }),
    ).toEqual({
      repository: 'acme/settings',
      branch: 'feat/layout',
      ticket: '#12',
      epic: 'acme/tracker#978',
    });
  });
});

describe('AgentLinkFiller with a mission record it can’t use', () => {
  it('adds nothing for a damaged record, and logs why', async () => {
    await store.record(mission);
    await writeFile(
      path.join(scratch.state.config.missionsDirectory, `${sessionId}.json`),
      'oops',
    );

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toBeUndefined();
    expect(await scratch.state.log()).toMatch(/mission-links pid=\d+ /);
  });

  it('adds nothing for a record that is a folder, and logs why', async () => {
    await mkdir(
      path.join(scratch.state.config.missionsDirectory, `${sessionId}.json`),
      { recursive: true },
    );

    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toBeUndefined();
    expect(await scratch.state.log()).toMatch(/mission-links pid=\d+ /);
  });

  it('adds nothing, and logs nothing, when there is no record', async () => {
    expect(
      await filler.fill({ sessionId, cwd: undefined, given: undefined }),
    ).toBeUndefined();
    expect(await scratch.state.log()).toBe('');
  });

  it('adds nothing for an ID too long for a link, and keeps the folder’s links', async () => {
    await store.record({ ...mission, id: 'x'.repeat(513) });
    const cwd = await scratch.repository(folder);

    expect(await filler.fill({ sessionId, cwd, given: undefined })).toEqual({
      repository: 'acme/settings',
      branch: 'feat/layout',
    });
  });
});
