import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { MissionScopeKey } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RecallFixtures } from '#src/__tests__/support/recall-fixtures/recall-fixtures.js';
import { RememberFixtures } from '#src/__tests__/support/remember-fixtures/remember-fixtures.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

const {
  OBSERVATION: observation,
  HANDOFF: handoff,
  SCOPE: scope,
} = RecallFixtures;

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('RecallTool finding the notes', () => {
  it('answers found with fetchedAt and memory', async () => {
    await RememberFixtures.mission(scratch);
    await RecallFixtures.install(scratch, [observation, handoff]);

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      structuredContent: {
        status: 'found',
        fetchedAt: expect.any(String),
        memory: { scope, notes: [observation, handoff] },
      },
      content: [{ text: expect.stringMatching(/fetched \d+ seconds? ago/) }],
    });
  });

  it('filters by kind', async () => {
    await RememberFixtures.mission(scratch);
    await RecallFixtures.install(scratch, [observation, handoff]);

    const reply = await scratch
      .recallTool()
      .call(RecallFixtures.args('handoff'));

    expect(reply).toMatchObject({
      structuredContent: { memory: { notes: [handoff] } },
    });
  });

  it('names the kind when nothing of that kind is kept', async () => {
    await RememberFixtures.mission(scratch);
    await RecallFixtures.install(scratch, [observation]);

    const reply = await scratch
      .recallTool()
      .call(RecallFixtures.args('decision'));

    expect(reply).toMatchObject({
      structuredContent: { status: 'found', memory: { notes: [] } },
      content: [{ text: expect.stringContaining('decision') }],
    });
  });

  it('refuses a kind that is not a note kind', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await scratch.recallTool().call(RecallFixtures.args('bogus'));

    expect(reply).toMatchObject({ isError: true });
  });

  it('quotes each note with its author and scope', async () => {
    await RememberFixtures.mission(scratch);
    await RecallFixtures.install(scratch, [observation]);

    const reply = await scratch.recallTool().call(RecallFixtures.args());
    const text = 'content' in reply ? reply.content[0].text : '';

    expect(text).toMatch(/^Notes kept for epic acme\/tracker#979, fetched /);
    expect(text).toContain(
      [
        'observation by builder on bench-1, filed under epic acme/tracker#979, ticket 1026, written 2026-12-05T10:00:00.000Z:',
        '> note: The relay keeps running.',
        '> usefulWhen: A test hangs.',
      ].join('\n'),
    );
  });
});

describe('RecallTool finding nothing to read', () => {
  it('answers no-mission without a mission record', async () => {
    await RecallFixtures.install(scratch, [observation]);

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      structuredContent: { status: 'unavailable', reason: 'no-mission' },
    });
  });

  it('answers no-bench without the folder', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      structuredContent: { status: 'unavailable', reason: 'no-bench' },
    });
  });

  it('says recall needs the bench daemon', async () => {
    await RememberFixtures.mission(scratch);

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      content: [
        { text: expect.stringContaining('recall needs the bench daemon') },
      ],
    });
  });

  it('answers not-fetched-yet with the folder but no file', async () => {
    await RememberFixtures.mission(scratch);
    await mkdir(scratch.state.config.missionMemoryDirectory, {
      recursive: true,
    });

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      structuredContent: { status: 'unavailable', reason: 'not-fetched-yet' },
    });
  });
});

describe('RecallTool reading damaged files', () => {
  it('answers not-fetched-yet when the copy does not parse', async () => {
    const key = MissionScopeKey.of(scope);

    if (key === null) {
      throw new Error('The scope has no key');
    }

    await RememberFixtures.mission(scratch);
    await mkdir(scratch.state.config.missionMemoryDirectory, {
      recursive: true,
    });
    await writeFile(
      path.join(
        scratch.state.config.missionMemoryDirectory,
        `${MissionScopeKey.name(key)}.json`,
      ),
      '{ not json',
    );

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toEqual(
      expect.objectContaining({
        structuredContent: { status: 'unavailable', reason: 'not-fetched-yet' },
      }),
    );
    expect(reply).not.toHaveProperty('isError');
    expect(await readFile(scratch.state.config.logPath, 'utf8')).toContain(
      'mission-memory',
    );
  });

  it('answers no-mission and logs when the mission record is damaged', async () => {
    await RememberFixtures.mission(scratch);
    await writeFile(
      path.join(
        scratch.state.config.missionsDirectory,
        `${FileSessionLedger.fileStem(RememberFixtures.SESSION)}.json`,
      ),
      '{ not json',
    );

    const reply = await scratch.recallTool().call(RecallFixtures.args());

    expect(reply).toMatchObject({
      structuredContent: { status: 'unavailable', reason: 'no-mission' },
    });
    expect(await readFile(scratch.state.config.logPath, 'utf8')).toContain(
      'recall',
    );
  });
});
