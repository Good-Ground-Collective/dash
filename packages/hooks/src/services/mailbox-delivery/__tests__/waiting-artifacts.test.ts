import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MailboxContentMissingError } from '#src/errors.js';

const firstId = ArtifactDelivery.FIRST_ENVELOPE;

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

const questionId = 'q-names-artifact';

class QuestionFixture {
  static naming(artifactId: string): string {
    return JSON.stringify({
      kind: 'agent.question',
      id: questionId,
      payload: { artifacts: [{ artifactId }] },
    });
  }
}

const setAsideName = `.${questionId}.json.bad`;

describe('WaitingArtifacts: questions naming an artifact rejected locally', () => {
  it('sets aside a question naming an artifact rejected with 422, logs it, posts the rest and does not loop on 409', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>big');
    const artifactFile = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      questionId,
      QuestionFixture.naming(ArtifactDelivery.ARTIFACT),
    );
    const other = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      'q-other',
    );
    ingest.artifactsRoute.refusals.set(sha256, {
      issue: 'too-large',
      message: 'Content is over 2 MiB',
    });

    expect(await ArtifactDelivery.delivery(state, ingest).deliverAll()).toBe(
      true,
    );

    expect(await TestRelay.exists(artifactFile)).toBe(false);
    expect(await TestRelay.exists(question)).toBe(false);
    expect(await TestRelay.exists(other)).toBe(false);
    expect(await readdir(path.dirname(question))).toEqual([setAsideName]);
    expect(ingest.mailboxIds).toEqual(['q-other']);
    expect(await state.relayLog()).toContain('QuestionArtifactMissingError');

    ingest.events.length = 0;
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    expect(ingest.events).toEqual([]);
  });
});

describe('WaitingArtifacts: questions a 409 names artifacts for', () => {
  it('sets aside a question a 409 names an artifact for when no artifact envelope waits for it, and delivers the rest', async () => {
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      questionId,
      QuestionFixture.naming(ArtifactDelivery.ARTIFACT),
    );
    const other = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      'q-other',
    );
    ingest.mailboxMissing = {
      hashes: [],
      artifactIds: [ArtifactDelivery.ARTIFACT],
    };
    ingest.mailboxMissingOnce = true;

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.events).toEqual([
      `post:${questionId},q-other`,
      'post:q-other',
    ]);
    expect(ingest.mailboxIds).toEqual(['q-other']);
    expect(await TestRelay.exists(other)).toBe(false);
    expect(await readdir(path.dirname(question))).toEqual([setAsideName]);
    expect(await state.relayLog()).toContain('QuestionArtifactMissingError');
  });

  it('keeps and retries a question whose artifact envelope still waits when a 409 names that artifact', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    const artifactFile = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      questionId,
      QuestionFixture.naming(ArtifactDelivery.ARTIFACT),
    );
    ingest.mailboxMissing = {
      hashes: [],
      artifactIds: [ArtifactDelivery.ARTIFACT],
    };
    ingest.mailboxMissingOnce = true;

    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MailboxContentMissingError);

    expect(await TestRelay.exists(artifactFile)).toBe(true);
    expect(await TestRelay.exists(question)).toBe(true);

    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    expect(ingest.mailboxIds).toEqual([firstId, questionId]);
  });
});
