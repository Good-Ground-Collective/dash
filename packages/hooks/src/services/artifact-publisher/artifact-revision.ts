import {
  ArtifactLockReleaseError,
  ArtifactRecordError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import type { PublishedArtifact } from '#src/services/artifact-publisher/artifact-publisher.js';
import type { ProcessLock } from '#src/services/file-lock/file-lock.js';

/**
 * Runs the write of a revision while holding the lock that keeps one artifact's revisions from
 * sharing a version number. Once the write has put the artifact out, a failure to release the lock
 * does not hide it: the revision comes back as an `ArtifactLockReleaseError` carrying what was
 * published, or as the `ArtifactRecordError` the write threw when its record failed too. A failure
 * before the write finished is thrown as it is.
 */
export class ArtifactRevision {
  static async hold(props: {
    lock: ProcessLock;
    write: () => Promise<PublishedArtifact>;
  }): Promise<PublishedArtifact> {
    let written: PublishedArtifact | ArtifactRecordError | undefined;

    try {
      return await props.lock.hold(async () => {
        try {
          const published = await props.write();
          written = published;
          return published;
        } catch (cause) {
          if (cause instanceof ArtifactRecordError) {
            written = cause;
          }
          throw cause;
        }
      });
    } catch (cause) {
      if (written instanceof ArtifactRecordError) {
        throw written;
      }
      if (written !== undefined) {
        throw new ArtifactLockReleaseError({ published: written, cause });
      }
      throw cause;
    }
  }
}
