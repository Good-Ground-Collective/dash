import { describe, expect, it } from 'vitest';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';

describe('ArtifactObjectKeys', () => {
  it('keeps a principal’s content under the principal', () => {
    const key = ArtifactObjectKeys.of({
      principalId: '00000000-0000-4000-8000-0000000000c1',
      sha256: 'a'.repeat(64),
    });

    expect(key).toBe(`00000000-0000-4000-8000-0000000000c1/${'a'.repeat(64)}`);
  });

  it('keeps a thumbnail under the hash of its image, where the artifact origin reads it', () => {
    const key = ArtifactObjectKeys.thumbnail({ sha256: 'b'.repeat(64) });

    expect(key).toBe(`thumbnails/${'b'.repeat(64)}.png`);
  });
});
