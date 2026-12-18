import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let adaId: string;
let graceKey: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  adaId = served.accounts.personIdOf({ email: 'ada@example.com' });
  const graceCookie = await served.accounts.signIn({
    email: 'grace@example.com',
  });
  const created = await served.accounts.createAccount({
    cookie: graceCookie,
    account: otherBench,
  });
  graceKey = `Bearer ${created.apiKey.secret}`;
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/agents/:reporterName/mailbox storing mission notes', () => {
  it('stores a note and answers created with its noteId', async () => {
    const note = MissionNoteFixtures.decision();

    const response = await served.deliverAsBench([note]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', noteId: note.id }],
    });
    expect(
      await served.missionNotes.listForScope({
        ownerUserId: adaId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '979',
      }),
    ).toEqual([
      expect.objectContaining({
        id: note.id,
        kind: 'decision',
        reportedBy: served.benchPrincipal(),
        author: expect.objectContaining({
          kind: 'agent',
          reporterName: 'seth-laptop',
        }),
      }),
    ]);
  });

  it('answers the same note sent again as a duplicate with the same noteId', async () => {
    const note = MissionNoteFixtures.handoff();
    await served.deliverAsBench([note]);

    const response = await served.deliverAsBench([note]);

    expect(response.body).toEqual({
      results: [{ outcome: 'duplicate', noteId: note.id }],
    });
    expect(served.missionNotes.size()).toBe(1);
  });

  it('marks the earlier decision as replaced by the new one', async () => {
    const earlier = MissionNoteFixtures.decision();
    const later = MissionNoteFixtures.decision({ replaces: earlier.id });

    await served.deliverAsBench([earlier, later]);

    expect(
      await served.missionNotes.find({ ownerUserId: adaId, id: earlier.id }),
    ).toMatchObject({ replacedBy: later.id });
  });
});

describe('POST /api/agents/:reporterName/mailbox refusing mission notes', () => {
  it('answers a note over 500 characters as note-too-long with its length and the limit', async () => {
    const note = MissionNoteFixtures.problem({
      whatBroke: 'w'.repeat(300),
      tried: 't'.repeat(201),
    });

    const response = await served.deliverAsBench([note]);

    expect(response.body).toEqual({
      results: [
        {
          outcome: 'invalid',
          reason: 'note-too-long',
          issues: [
            {
              path: 'payload',
              message: expect.stringMatching(/500 characters.*501/u),
            },
          ],
        },
      ],
    });
    expect(served.missionNotes.size()).toBe(0);
  });

  it('answers a fourth observation for one ticket as observation-limit and stores nothing', async () => {
    const ticket = 'example/widgets#12';
    await served.deliverAsBench(
      Array.from({ length: 3 }, () =>
        MissionNoteFixtures.observation({ ticket }),
      ),
    );

    const response = await served.deliverAsBench([
      MissionNoteFixtures.observation({ ticket }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'observation-limit' }],
    });
    expect(served.missionNotes.size()).toBe(3);
  });
});

describe('POST /api/agents/:reporterName/mailbox refusing a replaces', () => {
  it('answers a replaces that names no current note as unknown-replaces', async () => {
    const note = MissionNoteFixtures.decision({ replaces: randomUUID() });

    const response = await served.deliverAsBench([note]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'unknown-replaces' }],
    });
    expect(served.missionNotes.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/mailbox mission notes of other owners', () => {
  it('answers a note id another owner stored as id-in-use and keeps the first note', async () => {
    const note = MissionNoteFixtures.observation();
    await served.deliverAsBench([note]);

    const response = await served.deliver({
      reporterName: 'seth-laptop',
      authorization: graceKey,
      messages: [note],
    });

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'id-in-use' }],
    });
    expect(served.missionNotes.size()).toBe(1);
  });
});
