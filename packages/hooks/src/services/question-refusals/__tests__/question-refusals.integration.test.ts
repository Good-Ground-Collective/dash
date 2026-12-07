import { readFile, writeFile } from 'node:fs/promises';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxDelivery } from '#src/services/mailbox-delivery/mailbox-delivery.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  await ingest.stop();
  await state.remove();
});

class DeliveryFixture {
  static delivery(
    openQuestions = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    }),
  ): MailboxDelivery {
    return new MailboxDelivery({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
      openQuestions,
      uploader: ArtifactDelivery.uploader(state, ingest),
    });
  }
}

describe('MailboxDelivery refused questions', () => {
  it('answers a question Mission Control refuses in its session inbox, with the reason and issues', async () => {
    const id = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
    ingest.invalidMailboxIds.set(id, 'malformed');
    const file = await state.writeEnvelope(
      'session-aaa',
      id,
      JSON.stringify({
        kind: 'agent.question',
        id,
        payload: { sessionId: 'session-aaa' },
      }),
    );

    await DeliveryFixture.delivery().deliverAll();

    const mailbox = new SessionMailbox({
      root: state.config.mailboxRoot,
      sessionId: 'session-aaa',
    });
    expect(await TestRelay.exists(file)).toBe(false);
    expect(
      agentAnswer.schema.parse(
        JSON.parse(await readFile(mailbox.answerFile(id), 'utf8')),
      ).payload,
    ).toMatchObject({
      questionId: id,
      outcome: 'refused',
      answeredIn: 'dash',
      answers: [],
      issues: [{ path: 'payload', message: 'rejected by the test' }],
    });
  });

  it('answers a lone oversized question in its inbox as too large', async () => {
    ingest.mailboxBodyLimit = 2_000;
    const id = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
    await state.writeEnvelope(
      'session-aaa',
      id,
      JSON.stringify({
        kind: 'agent.question',
        id,
        payload: { sessionId: 'session-aaa', text: 'x'.repeat(5_000) },
      }),
    );

    await DeliveryFixture.delivery().deliverAll();

    const mailbox = new SessionMailbox({
      root: state.config.mailboxRoot,
      sessionId: 'session-aaa',
    });
    expect(
      agentAnswer.schema.parse(
        JSON.parse(await readFile(mailbox.answerFile(id), 'utf8')),
      ).payload,
    ).toMatchObject({
      outcome: 'refused',
      issues: [{ path: '', message: 'too-large' }],
    });
  });
});

describe('MailboxDelivery when a refusal cannot be written', () => {
  it('deletes that question after logging, and still delivers the other sessions', async () => {
    const stuckId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
    ingest.invalidMailboxIds.set(stuckId, 'malformed');
    const stuck = await state.writeEnvelope(
      'session-aaa',
      stuckId,
      JSON.stringify({
        kind: 'agent.question',
        id: stuckId,
        payload: { sessionId: 'session-aaa' },
      }),
    );
    const mailbox = new SessionMailbox({
      root: state.config.mailboxRoot,
      sessionId: 'session-aaa',
    });
    await writeFile(mailbox.inboxDirectory, 'not a folder');
    const other = await state.writeEnvelope('session-bbb', 'q-other');

    await DeliveryFixture.delivery().deliverAll();

    expect(await TestRelay.exists(stuck)).toBe(false);
    expect(await state.relayLog()).toContain('EEXIST');
    expect(await TestRelay.exists(other)).toBe(false);
    expect(ingest.mailboxIds).toContain('q-other');
  });
});
