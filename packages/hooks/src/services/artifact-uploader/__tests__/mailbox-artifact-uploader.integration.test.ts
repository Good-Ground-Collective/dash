import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MissionControlUnavailableError } from '#src/errors.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';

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

describe('MailboxArtifactUploader key hygiene', () => {
  it('puts nothing of the key in the relay log when the error is logged, for an HTTP failure or a refused connection', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    const log = new FileHookLog({ logPath: state.config.relayLogPath });
    ingest.artifactsRoute.status = 500;
    const failures: unknown[] = [];
    failures.push(
      await ArtifactDelivery.delivery(state, ingest)
        .deliverAll()
        .catch((cause: unknown) => cause),
    );
    ingest.artifactsRoute.status = undefined;
    await ingest.stop();
    failures.push(
      await ArtifactDelivery.delivery(state, ingest)
        .deliverAll()
        .catch((cause: unknown) => cause),
    );

    for (const cause of failures) {
      expect(cause).toBeInstanceOf(MissionControlUnavailableError);
      log.failure({ event: 'relay', cause, now: new Date() });
    }

    const written = await state.relayLog();
    expect(written).toContain('MissionControlUnavailableError');
    expect(written).not.toContain(FakeIngest.API_KEY);
  });
});

describe('MailboxArtifactUploader content size', () => {
  it('rejects a file over the 2 MiB cap as too-large without sending any PUT', async () => {
    const big = 'x'.repeat(2 * 1024 * 1024 + 1);
    const sha256 = await ArtifactDelivery.content(state, big);
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
      bytes: 10,
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(file)).toBe(false);
    expect(ingest.artifactsRoute.puts).toEqual([]);
    const status = await ArtifactDelivery.status(state, 1);
    expect(status.payload.problems[0].code).toBe('too-large');
  });

  it('rejects a file whose size is not the envelope’s bytes as hash-mismatch without sending any PUT', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>twelve bytes!!');
    await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
      bytes: 10,
    });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(ingest.artifactsRoute.puts).toEqual([]);
    const status = await ArtifactDelivery.status(state, 1);
    expect(status.payload.problems[0].code).toBe('hash-mismatch');
  });

  it('turns a 413 on the PUT into a too-large rejection instead of retrying', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [sha256],
    });
    ingest.artifactsRoute.putStatus = 413;

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await TestRelay.exists(file)).toBe(false);
    const status = await ArtifactDelivery.status(state, 1);
    expect(status.payload).toMatchObject({
      state: 'rejected',
      problems: [{ code: 'too-large' }],
    });
  });
});
