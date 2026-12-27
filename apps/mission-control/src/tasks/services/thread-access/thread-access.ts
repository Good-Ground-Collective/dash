import { z } from 'zod';

import type { ResearchThread } from '#src/tasks/contracts/task.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';

const storedThreadAccessPropsSchema = z.object({
  threads: z.custom<Pick<ResearchThreadRepository, 'find'>>(),
});

export interface ThreadAccess {
  /** The thread of the workspace. Rejects with `ThreadNotFoundError` for any other. */
  require(props: {
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread>;
}

export class StoredThreadAccess implements ThreadAccess {
  private readonly threads: Pick<ResearchThreadRepository, 'find'>;

  constructor(props: z.input<typeof storedThreadAccessPropsSchema>) {
    this.threads = storedThreadAccessPropsSchema.parse(props).threads;
  }

  async require(props: {
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const thread = await this.threads.find(props);
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.threadId });
    }
    return thread;
  }
}
