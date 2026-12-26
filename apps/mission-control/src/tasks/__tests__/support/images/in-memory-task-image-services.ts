import { z } from 'zod';

import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { FencedBenchTaskImages } from '#src/tasks/images/services/bench-task-images/bench-task-images.ts';
import { StoredOwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import { StoredTaskImageRemoval } from '#src/tasks/images/services/task-image-removal/task-image-removal.ts';

const inMemoryTaskImageServicesPropsSchema = z.object({
  world: z.custom<InMemoryTaskWorld>(),
  configured: z
    .boolean()
    .default(true)
    .describe('Whether artifact storage is configured.'),
});

/** The image services over the in-memory task world and an in-memory object store, which is absent when artifact storage is not configured. */
export class InMemoryTaskImageServices {
  readonly store: InMemoryObjectStore | null;
  readonly owned: StoredOwnedTaskImages;
  readonly bench: FencedBenchTaskImages;
  readonly removal: StoredTaskImageRemoval;

  constructor(props: z.input<typeof inMemoryTaskImageServicesPropsSchema>) {
    const parsed = inMemoryTaskImageServicesPropsSchema.parse(props);
    const { world } = parsed;
    const { tasks, images } = world;
    this.store = parsed.configured ? new InMemoryObjectStore() : null;
    this.owned = new StoredOwnedTaskImages({
      tasks,
      images,
      store: this.store,
      workspaces: world.workspaces,
    });
    this.bench = new FencedBenchTaskImages({
      tasks,
      images,
      store: this.store,
    });
    this.removal = new StoredTaskImageRemoval({ images, store: this.store });
  }
}
