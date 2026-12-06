import { createHash } from 'node:crypto';

import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { ThumbnailStore } from '#src/artifacts/services/thumbnail-store/thumbnail-store.ts';

const objectThumbnailStorePropsSchema = z.object({
  store: z.custom<ObjectStore>(),
});

/** Keeps thumbnails in the object store as content-addressed PNGs. */
export class ObjectThumbnailStore implements ThumbnailStore {
  private readonly store: ObjectStore;

  constructor(props: z.input<typeof objectThumbnailStorePropsSchema>) {
    this.store = objectThumbnailStorePropsSchema.parse(props).store;
  }

  async keep(props: { png: Uint8Array }): Promise<string> {
    const sha256 = createHash('sha256').update(props.png).digest('hex');
    const key = ArtifactObjectKeys.thumbnail({ sha256 });
    if ((await this.store.head(key)) === null) {
      await this.store.put(key, props.png, 'image/png');
    }
    return sha256;
  }
}
