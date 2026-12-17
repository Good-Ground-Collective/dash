import { mkdir, readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';
import { VerdictKey } from '#src/services/open-questions/verdict-key.js';

const envelopeId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c01';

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

interface SavedAwaiting {
  awaitingVerdicts: Record<string, number>;
}

class VerdictWaitFixture {
  static async saved(): Promise<SavedAwaiting> {
    return JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8'));
  }

  static async publish(): Promise<string> {
    const sha256 = await ArtifactDelivery.content(state, '<p>hello</p>');
    return ArtifactDelivery.publish(state, {
      id: envelopeId,
      sha256s: [sha256],
      version: 2,
    });
  }
}

describe('MailboxDelivery waiting for artifact verdicts', () => {
  it('awaits the verdict of an artifact Mission Control took, saved before the file goes', async () => {
    const file = await VerdictWaitFixture.publish();

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(file)).toBe(false);
    expect(
      Object.keys((await VerdictWaitFixture.saved()).awaitingVerdicts),
    ).toEqual([VerdictKey.of(ArtifactDelivery.ARTIFACT, 2)]);
  });

  it('leaves the reason an artifact was refused as invalid, awaits nothing and writes no verdict', async () => {
    ingest.invalidMailboxIds.set(envelopeId, 'malformed');
    const file = await VerdictWaitFixture.publish();

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    const mailbox = ArtifactDelivery.mailbox(state);
    expect(await TestRelay.exists(file)).toBe(false);
    expect(
      JSON.parse(
        await readFile(
          mailbox.refusedArtifactFile(ArtifactDelivery.ARTIFACT, 2),
          'utf8',
        ),
      ),
    ).toEqual({
      artifactId: ArtifactDelivery.ARTIFACT,
      version: 2,
      reason: 'malformed',
      issues: [{ path: 'payload', message: 'rejected by the test' }],
    });
    expect(await ArtifactDelivery.inboxNames(state)).toEqual([]);
    expect(await TestRelay.exists(state.config.openQuestionsPath)).toBe(false);
  });
});

describe('MailboxDelivery republishing a refused artifact', () => {
  it('deletes the refusal once the corrected artifact is published again and taken', async () => {
    ingest.invalidMailboxIds.set(envelopeId, 'malformed');
    await VerdictWaitFixture.publish();
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    const record = ArtifactDelivery.mailbox(state).refusedArtifactFile(
      ArtifactDelivery.ARTIFACT,
      2,
    );
    expect(await TestRelay.exists(record)).toBe(true);

    ingest.invalidMailboxIds.clear();
    await VerdictWaitFixture.publish();
    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(record)).toBe(false);
    expect(
      Object.keys((await VerdictWaitFixture.saved()).awaitingVerdicts),
    ).toEqual([VerdictKey.of(ArtifactDelivery.ARTIFACT, 2)]);
  });

  it('stops awaiting a refused artifact even when the refusal cannot be written', async () => {
    const questions = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    });
    questions.noteDelivered({
      kind: 'agent.artifact',
      payload: { artifactId: ArtifactDelivery.ARTIFACT, version: 2 },
    });
    ingest.invalidMailboxIds.set(envelopeId, 'malformed');
    const sha256 = await ArtifactDelivery.content(state, '<p>hello</p>');
    const file = await ArtifactDelivery.publish(state, {
      id: envelopeId,
      sha256s: [sha256],
      version: 2,
    });
    await mkdir(
      ArtifactDelivery.mailbox(state).refusedArtifactFile(
        ArtifactDelivery.ARTIFACT,
        2,
      ),
      { recursive: true },
    );

    await ArtifactDelivery.delivery(
      state,
      ingest,
      undefined,
      questions,
    ).deliverAll();

    expect(questions.awaitingVerdictSize).toBe(0);
    expect(await TestRelay.exists(file)).toBe(false);
    expect(await state.relayLog()).toContain('EISDIR');
  });
});
