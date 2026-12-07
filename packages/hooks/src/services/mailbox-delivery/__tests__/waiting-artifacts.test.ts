import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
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
  it('sets aside a question naming an artifact rejected with 422 once Mission Control answers 409 for it, logs it, posts the rest and does not loop on 409', async () => {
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
    ingest.mailboxMissing = {
      hashes: [],
      artifactIds: [ArtifactDelivery.ARTIFACT],
    };
    ingest.mailboxMissingFor = questionId;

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

describe('WaitingArtifacts: a question whose artifact Mission Control holds an earlier version of', () => {
  it('is sent, not set aside, when a newer version is rejected locally', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>big');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      questionId,
      QuestionFixture.naming(ArtifactDelivery.ARTIFACT),
    );
    ingest.artifactsRoute.refusals.set(sha256, {
      issue: 'too-large',
      message: 'Content is over 2 MiB',
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.mailboxIds).toEqual([questionId]);
    expect(await TestRelay.exists(question)).toBe(false);
    expect(await readdir(path.dirname(question))).toEqual([]);
  });
});

describe('WaitingArtifacts: a question set aside is refused in its inbox', () => {
  it('answers the question with the path that names the artifact', async () => {
    const refusedId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
    const sha256 = await ArtifactDelivery.content(state, '<p>big</p>');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      refusedId,
      JSON.stringify({
        kind: 'agent.question',
        id: refusedId,
        payload: {
          sessionId: ArtifactDelivery.SESSION,
          artifacts: [{ artifactId: ArtifactDelivery.ARTIFACT }],
        },
      }),
    );
    ingest.artifactsRoute.refusals.set(sha256, {
      issue: 'too-large',
      message: 'Content is over 2 MiB',
    });
    ingest.mailboxMissing = {
      hashes: [],
      artifactIds: [ArtifactDelivery.ARTIFACT],
    };
    ingest.mailboxMissingOnce = true;

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    const mailbox = new SessionMailbox({
      root: state.config.mailboxRoot,
      sessionId: ArtifactDelivery.SESSION,
    });
    expect(
      JSON.parse(await readFile(mailbox.answerFile(refusedId), 'utf8')),
    ).toMatchObject({
      kind: 'agent.answer',
      payload: {
        questionId: refusedId,
        outcome: 'refused',
        issues: [{ path: 'payload.artifacts.0.artifactId' }],
      },
    });
  });
});

describe('WaitingArtifacts: a refusal that cannot be written', () => {
  it('is logged and the question is set aside all the same', async () => {
    const refusedId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      refusedId,
      JSON.stringify({
        kind: 'agent.question',
        id: refusedId,
        payload: {
          sessionId: ArtifactDelivery.SESSION,
          artifacts: [{ artifactId: ArtifactDelivery.ARTIFACT }],
        },
      }),
    );
    const mailbox = new SessionMailbox({
      root: state.config.mailboxRoot,
      sessionId: ArtifactDelivery.SESSION,
    });
    await writeFile(mailbox.inboxDirectory, 'not a folder');
    ingest.mailboxMissing = {
      hashes: [],
      artifactIds: [ArtifactDelivery.ARTIFACT],
    };
    ingest.mailboxMissingOnce = true;

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(question)).toBe(false);
    expect(await state.relayLog()).toContain('EEXIST');
    expect(await readdir(path.dirname(question))).toEqual([
      `.${refusedId}.json.bad`,
    ]);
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

  it('resends one at a time when a 409 names an artifact whose envelope still waits, so both deliver in the same pass', async () => {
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

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.events.filter((event) => event.startsWith('post:'))).toEqual([
      `post:${firstId},${questionId}`,
      `post:${firstId}`,
      `post:${questionId}`,
    ]);
    expect(ingest.mailboxIds).toEqual([firstId, questionId]);
    expect(await TestRelay.exists(artifactFile)).toBe(false);
    expect(await TestRelay.exists(question)).toBe(false);
  });
});

describe('MailboxDelivery: a batch answered 409', () => {
  it('resends a batch answered 409 one envelope at a time, delivers what gets through and keeps the one that still answers 409 for the next pass', async () => {
    const stuck = await state.writeEnvelope(ArtifactDelivery.SESSION, 'q-a');
    const other = await state.writeEnvelope(ArtifactDelivery.SESSION, 'q-b');
    ingest.mailboxMissing = { hashes: [], artifactIds: [] };
    ingest.mailboxMissingFor = 'q-a';

    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MailboxContentMissingError);

    expect(ingest.events).toEqual(['post:q-a,q-b', 'post:q-a', 'post:q-b']);
    expect(ingest.mailboxIds).toEqual(['q-b']);
    expect(await TestRelay.exists(stuck)).toBe(true);
    expect(await TestRelay.exists(other)).toBe(false);

    ingest.mailboxMissing = undefined;
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    expect(ingest.mailboxIds).toEqual(['q-b', 'q-a']);
  });
});

describe('WaitingArtifacts: artifacts ahead of questions across batches', () => {
  it('posts an artifact before a question naming it that sorts into an earlier batch, so the pass cannot stall on a 409', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>late</p>');
    const artifactFile = await ArtifactDelivery.publish(state, {
      id: ArtifactDelivery.SECOND_ENVELOPE,
      sha256s: [sha256],
    });
    const question = await state.writeEnvelope(
      ArtifactDelivery.SESSION,
      '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a01',
      JSON.stringify({
        kind: 'agent.question',
        id: 'q-early',
        payload: { artifacts: [{ artifactId: ArtifactDelivery.ARTIFACT }] },
      }),
    );
    await ArtifactDelivery.delivery(state, ingest, 1).deliverAll();

    expect(ingest.mailboxIds).toEqual([
      ArtifactDelivery.SECOND_ENVELOPE,
      'q-early',
    ]);
    expect(await TestRelay.exists(artifactFile)).toBe(false);
    expect(await TestRelay.exists(question)).toBe(false);
  });
});
