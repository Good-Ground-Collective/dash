import { z } from 'zod';

import type { ArtifactLibraryPosition } from '#src/artifacts/contracts/artifact-library-records.ts';

const positionSchema = z.object({
  reportedAt: z.iso.datetime({ offset: true }),
  artifactId: z.uuid(),
});

/**
 * Where a page of the artifact library stopped: the time the newest accepted version of the last artifact was reported, and that artifact's id. The pair is the cursor, so artifacts reported at the same moment are each visited once. The time keeps the database's full precision, which a JavaScript date cannot.
 */
export class ArtifactLibraryCursor {
  /** Reads a cursor an earlier page gave out, and refuses any other text. */
  static readonly SCHEMA = z
    .string()
    .max(512)
    .transform((text, context): ArtifactLibraryPosition => {
      try {
        return positionSchema.parse(
          JSON.parse(Buffer.from(text, 'base64url').toString('utf8')),
        );
      } catch {
        context.addIssue({
          code: 'custom',
          message: 'Not a cursor this list gave out.',
        });
        return z.NEVER;
      }
    });

  static encode(position: ArtifactLibraryPosition): string {
    return Buffer.from(JSON.stringify(position), 'utf8').toString('base64url');
  }
}
