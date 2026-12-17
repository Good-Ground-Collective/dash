import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ArtifactLockReleaseError,
  ArtifactRecordError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import type { PublishedArtifact } from '#src/services/artifact-publisher/artifact-publisher.js';
import { ArtifactRevision } from '#src/services/artifact-publisher/artifact-revision.js';
import type { ProcessLock } from '#src/services/file-lock/file-lock.js';

const published: PublishedArtifact = {
  artifactId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01',
  version: 2,
  envelopeId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c77',
  variants: [{ key: 'A', sha256: 'a'.repeat(64) }],
};

const diskFull = new Error('disk full');

class Locks {
  static holding(): ProcessLock {
    return { hold: (work) => work() };
  }

  static failingToRelease(): ProcessLock {
    return {
      hold: async (work) => {
        await work();
        throw diskFull;
      },
    };
  }

  static failingToTake(): ProcessLock {
    return { hold: () => Promise.reject(diskFull) };
  }

  static async failure(work: Promise<unknown>): Promise<Error | undefined> {
    return work.then(
      () => undefined,
      (cause: unknown) => z.instanceof(Error).parse(cause),
    );
  }
}

describe('ArtifactRevision holding the lock', () => {
  it('returns what the write published', async () => {
    expect(
      await ArtifactRevision.hold({
        lock: Locks.holding(),
        write: () => Promise.resolve(published),
      }),
    ).toEqual(published);
  });

  it('throws the failure of a write that put nothing out, as it is', async () => {
    const failure = await Locks.failure(
      ArtifactRevision.hold({
        lock: Locks.holding(),
        write: () => Promise.reject(diskFull),
      }),
    );

    expect(failure).toBe(diskFull);
  });

  it('throws the failure of taking the lock as it is, without writing', async () => {
    let written = false;

    const failure = await Locks.failure(
      ArtifactRevision.hold({
        lock: Locks.failingToTake(),
        write: () => {
          written = true;
          return Promise.resolve(published);
        },
      }),
    );

    expect({ failure, written }).toEqual({ failure: diskFull, written: false });
  });
});

describe('ArtifactRevision when the lock cannot be released after the write', () => {
  it('throws what was published, with the failure as its cause', async () => {
    const failure = await Locks.failure(
      ArtifactRevision.hold({
        lock: Locks.failingToRelease(),
        write: () => Promise.resolve(published),
      }),
    );

    expect(failure).toBeInstanceOf(ArtifactLockReleaseError);
    expect(failure).toMatchObject({
      published,
      recordSaved: true,
      cause: diskFull,
    });
  });

  it('throws the failure of the record, which carries what was published, when the record failed too', async () => {
    const recordFailure = new ArtifactRecordError({
      published,
      cause: diskFull,
    });

    const failure = await Locks.failure(
      ArtifactRevision.hold({
        lock: Locks.failingToRelease(),
        write: () => Promise.reject(recordFailure),
      }),
    );

    expect(failure).toBe(recordFailure);
  });
});
