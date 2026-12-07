import { randomUUID } from 'node:crypto';

import { InMemoryArtifactComments } from '#src/artifacts/__tests__/support/in-memory-artifact-comments.ts';
import { InMemoryArtifactObjects } from '#src/artifacts/__tests__/support/in-memory-artifact-objects.ts';
import { InMemoryArtifactRenders } from '#src/artifacts/__tests__/support/in-memory-artifact-renders.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type { ArtifactWorld } from '#src/artifacts/__tests__/support/artifact-world.ts';

/** The artifact repositories held in memory. */
export class InMemoryArtifactWorld implements ArtifactWorld {
  readonly objects = new InMemoryArtifactObjects();
  readonly artifacts = new InMemoryArtifacts();
  readonly renders = new InMemoryArtifactRenders({
    artifacts: this.artifacts,
  });
  readonly comments = new InMemoryArtifactComments({
    artifacts: this.artifacts,
  });

  async question(): Promise<string> {
    const id = randomUUID();
    this.artifacts.links.open(id);
    return id;
  }

  async closeQuestion(questionId: string): Promise<void> {
    this.artifacts.links.close(questionId);
  }
}
