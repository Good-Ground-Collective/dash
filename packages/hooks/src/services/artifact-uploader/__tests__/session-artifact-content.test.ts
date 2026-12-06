import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';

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

class ContentFixture {
  static exists(sha256: string): Promise<boolean> {
    return TestRelay.exists(
      ArtifactDelivery.mailbox(state).artifactFile(sha256),
    );
  }
}

describe('SessionArtifactContent waiting', () => {
  it('counts content waiting to upload as undelivered, until it has sat unclaimed past the grace period', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    const delivery = ArtifactDelivery.delivery(state, ingest);

    expect(await delivery.hasUndelivered()).toBe(true);

    await ArtifactDelivery.age(state, sha256);
    expect(await delivery.hasUndelivered()).toBe(false);
  });

  it('no longer counts content once it is confirmed', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });
    await ArtifactDelivery.delivery(state, ingest).deliverAll();
    await ArtifactDelivery.content(state, '<p>x');

    expect(
      await ArtifactDelivery.delivery(state, ingest).hasUndelivered(),
    ).toBe(false);
  });
});

describe('SessionArtifactContent sweeping', () => {
  it('deletes content once no envelope waiting in the session names it', async () => {
    const sha256 = await ArtifactDelivery.content(state, '<p>x');
    await ArtifactDelivery.publish(state, { id: firstId, sha256s: [sha256] });

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await ContentFixture.exists(sha256)).toBe(false);
  });

  it('keeps content a waiting envelope names and content nobody has claimed yet, and deletes confirmed content nothing names', async () => {
    const used = await ArtifactDelivery.content(state, '<p>used');
    const done = await ArtifactDelivery.content(state, '<p>done');
    const fresh = await ArtifactDelivery.content(state, '<p>fresh');
    const file = await ArtifactDelivery.publish(state, {
      id: firstId,
      sha256s: [used],
    });
    await writeFile(
      state.config.confirmedArtifactsPath,
      JSON.stringify({
        confirmedAtMs: { [used]: Date.now(), [done]: Date.now() },
      }),
    );

    await ArtifactDelivery.uploader(state, ingest).sweep([file]);

    expect(await ContentFixture.exists(used)).toBe(true);
    expect(await ContentFixture.exists(fresh)).toBe(true);
    expect(await ContentFixture.exists(done)).toBe(false);
  });

  it('deletes unclaimed content that has aged past the grace period once the session delivers', async () => {
    const orphan = await ArtifactDelivery.content(state, '<p>orphan');
    await ArtifactDelivery.age(state, orphan);
    await state.writeEnvelope('session-a', 'q-1');

    await ArtifactDelivery.delivery(state, ingest).deliverAll();

    expect(await ContentFixture.exists(orphan)).toBe(false);
  });
});
