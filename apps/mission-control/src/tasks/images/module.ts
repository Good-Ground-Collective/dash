import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleTaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  type BenchTaskImages,
  FencedBenchTaskImages,
} from '#src/tasks/images/services/bench-task-images/bench-task-images.ts';
import {
  type OwnedTaskImages,
  StoredOwnedTaskImages,
} from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import {
  StoredTaskImageRemoval,
  type TaskImageRemoval,
} from '#src/tasks/images/services/task-image-removal/task-image-removal.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** Everything the images part of tasks adds to the tasks module, built over one database and one object store. */
export interface TaskImagesModule {
  /** A member's side: uploading an image and checking the ones a message names. */
  images: OwnedTaskImages;
  /** The bench's side: reading an image under the task's claim. */
  benchImages: BenchTaskImages;
  /** Clears a task's images out of the database and the store. */
  imageRemoval: TaskImageRemoval;
}

/** Builds the image services on the database, keeping the bytes in `store`, which is null while artifact storage is not configured. */
export class DrizzleTaskImagesModule {
  static on(props: {
    database: Database;
    store: ObjectStore | null;
    tasks: TaskRepository;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): TaskImagesModule {
    const { store, tasks, workspaces } = props;
    const images = new DrizzleTaskImageRepository({
      database: props.database,
    });

    return {
      images: new StoredOwnedTaskImages({
        tasks,
        images,
        store,
        workspaces,
      }),
      benchImages: new FencedBenchTaskImages({ tasks, images, store }),
      imageRemoval: new StoredTaskImageRemoval({ images, store }),
    };
  }
}
