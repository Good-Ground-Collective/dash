import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import {
  MailboxContentMissingError,
  MissionControlRefusedKeyError,
  MissionControlUnavailableError,
} from '#src/errors.js';

const firstId = ArtifactDelivery.FIRST_ENVELOPE;
const secondId = ArtifactDelivery.SECOND_ENVELOPE;

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await ingest.stop();
  await state.remove();
});

describe('MailboxArtifactUploader before a batch is posted', () => {
  it('checks and uploads the content of every variant before it posts the envelopes', async () => {
    const one = await ArtifactDelivery.content(state, '<p>one');
    const two = await ArtifactDelivery.content(state, '<p>two');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [one, two] });

    expect(await ArtifactDelivery.delivery(state, ingest).deliverAll()).toBe(
      true,
    );

    expect(ingest.events).toEqual([
      `head:${one}`,
      `put:${one}`,
      `head:${two}`,
      `put:${two}`,
      `post:${firstId}`,
    ]);
    expect(ingest.artifactsRoute.held.get(one)).toEqual({
      bytes: Buffer.from('<p>one'),
      mediaType: 'text/html',
    });
  });

  it('skips the upload of content Mission Control holds, and the HEAD of content it confirmed before', async () => {
    const held = await ArtifactDelivery.content(state, '<p>held');
    const fresh = await ArtifactDelivery.content(state, '<p>fresh');
    ingest.artifactsRoute.hold(held);
    await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [held, fresh],
    });
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    expect(ingest.artifactsRoute.puts).toEqual([fresh]);

    await ArtifactDelivery.publish(state, {
      id: secondId,
      sha256s: [held, fresh],
      version: 2,
    });
    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.artifactsRoute.heads).toEqual([held, fresh]);
    expect(ingest.mailboxIds).toEqual([firstId, secondId]);
    const stored = JSON.parse(
      await readFile(state.config.confirmedArtifactsPath, 'utf8'),
    );
    expect(Object.keys(stored.confirmedAtMs).sort()).toEqual(
      [held, fresh].sort(),
    );
  });

  it('uploads content shared by two envelopes of a batch once', async () => {
    const shared = await ArtifactDelivery.content(state, '<p>shared');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [shared] });
    await ArtifactDelivery.publish(state, {
      id: secondId,
      sha256s: [shared],
      version: 2,
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.artifactsRoute.puts).toEqual([shared]);
    expect(ingest.mailboxIds).toEqual([firstId, secondId]);
  });
});

describe('MailboxArtifactUploader rejections', () => {
  it('writes the refusal into the inbox as a rejected artifact.status and deletes the envelope when the upload is refused with 422', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>big');
    const kept = await state.writeEnvelope('session-a', 'q-1');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
      version: 3,
    });
    ingest.artifactsRoute.refusals.set(sha256, {
      issue: 'too-large',
      message: 'Content is over 2 MiB',
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(file)).toBe(false);
    expect(await TestRelay.exists(kept)).toBe(false);
    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(await ArtifactDelivery.inboxNames(state)).toEqual([
      `${ArtifactDelivery.ARTIFACT}.v3.status.json`,
    ]);
    expect(await ArtifactDelivery.status(state, 3)).toMatchObject({
      kind: 'artifact.status',
      payload: {
        sessionId: 'session-a',
        artifactId: ArtifactDelivery.ARTIFACT,
        artifactVersion: 3,
        state: 'rejected',
        problems: [{ code: 'too-large', message: 'Content is over 2 MiB' }],
      },
    });
    expect(await state.relayLog()).toContain('ArtifactRejectedError');
  });

  it('maps an unsupported media type to unsupported-kind', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    ingest.artifactsRoute.refusals.set(sha256, {
      issue: 'unsupported-media-type',
      message: 'No such type',
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    const status = await ArtifactDelivery.status(state, 1);
    expect(status.payload.problems[0].code).toBe('unsupported-kind');
  });

  it('writes a hash-mismatch rejection and deletes the envelope when the content file is missing locally', async () => {
    const sha256 = ArtifactDelivery.sha256('<p>never written');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });

    expect(await ArtifactDelivery.delivery(state, ingest).deliverAll()).toBe(
      true,
    );

    expect(await TestRelay.exists(file)).toBe(false);
    expect(ingest.artifactsRoute.puts).toEqual([]);
    expect(ingest.mailboxIds).toEqual([]);
    const status = await ArtifactDelivery.status(state, 1);
    expect(status.payload.problems[0].code).toBe('hash-mismatch');
  });
});

describe('MailboxArtifactUploader when Mission Control cannot take the upload', () => {
  it.each([401, 403])(
    'throws the refused-key error on a %s and keeps every file',
    async (status) => {
      const sha256 = await ArtifactDelivery.content(state, '<p>x');
      const file = await ArtifactDelivery.publish(state, {
        id: firstId,
        sha256s: [sha256],
      });
      ingest.artifactsRoute.status = status;

      await expect(
        ArtifactDelivery.delivery(state, ingest).deliverAll(),
      ).rejects.toBeInstanceOf(MissionControlRefusedKeyError);

      expect(await TestRelay.exists(file)).toBe(true);
      expect(ingest.mailboxIds).toEqual([]);
    },
  );
});

describe('MailboxArtifactUploader when Mission Control is struggling', () => {
  it('keeps every file and posts nothing on a 5xx, then delivers once Mission Control is back', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });
    ingest.artifactsRoute.status = 503;

    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MissionControlUnavailableError);

    expect(await TestRelay.exists(file)).toBe(true);
    expect(await ArtifactDelivery.inboxNames(state)).toEqual([]);
    expect(ingest.mailboxIds).toEqual([]);

    ingest.artifactsRoute.status = undefined;
    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.mailboxIds).toEqual([firstId]);
  });

  it('keeps every file when the connection fails', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });
    await ingest.stop();

    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MissionControlUnavailableError);

    expect(await TestRelay.exists(file)).toBe(true);
  });

  it('uploads with a 60 second timeout, checks with the heartbeat one, and never logs the key', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    ingest.artifactsRoute.status = 500;
    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MissionControlUnavailableError);
    ingest.artifactsRoute.status = undefined;

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    const requested = timeout.mock.calls.map(([ms]) => ms);
    expect(requested).toContain(60_000);
    expect(requested).toContain(30_000);
    expect(await state.relayLog()).not.toContain(FakeIngest.API_KEY);
  });
});

describe('MailboxArtifactUploader when the mailbox route lacks content', () => {
  it('keeps the files, forgets the hashes it believed held, and checks again on the next pass', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    await ArtifactDelivery.content(state, '<p>x');
    const again = await ArtifactDelivery.publish(state, {
      id: secondId,
      sha256s: [sha256],
      version: 2,
    });
    ingest.mailboxMissing = { hashes: [sha256], artifactIds: [] };
    ingest.artifactsRoute.held.clear();
    ingest.events.length = 0;

    await expect(
      ArtifactDelivery.delivery(state, ingest).deliverAll(),
    ).rejects.toBeInstanceOf(MailboxContentMissingError);

    expect(await TestRelay.exists(again)).toBe(true);
    expect(ingest.events).toEqual([`post:${secondId}`]);

    ingest.mailboxMissing = undefined;
    ingest.events.length = 0;
    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.events).toEqual([
      `head:${sha256}`,
      `put:${sha256}`,
      `post:${secondId}`,
    ]);
    expect(await TestRelay.exists(again)).toBe(false);
  });
});
