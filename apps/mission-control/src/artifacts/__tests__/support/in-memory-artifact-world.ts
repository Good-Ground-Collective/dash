import { randomUUID } from 'node:crypto';

import { InMemoryArtifactComments } from '#src/artifacts/__tests__/support/in-memory-artifact-comments.ts';
import { InMemoryArtifactObjects } from '#src/artifacts/__tests__/support/in-memory-artifact-objects.ts';
import { InMemoryArtifactRenders } from '#src/artifacts/__tests__/support/in-memory-artifact-renders.ts';
import { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { InMemoryArtifactTickets } from '#src/artifacts/__tests__/support/tickets/in-memory-artifact-tickets.ts';
import { InMemoryArtifactLibrary } from '#src/artifacts/__tests__/support/library/in-memory-artifact-library.ts';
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

  readonly tickets = new InMemoryArtifactTickets({ artifacts: this.artifacts });

  readonly library = new InMemoryArtifactLibrary({
    artifacts: this.artifacts,
  });

  async stampVersion(versionId: string, at: Date): Promise<void> {
    this.artifacts.stampVersion(versionId, at);
  }

  async question(): Promise<string> {
    const id = randomUUID();
    this.artifacts.links.open(id);
    return id;
  }

  async closeQuestion(questionId: string): Promise<void> {
    this.artifacts.links.close(questionId);
  }

  async questionAbout(ticket: string): Promise<string> {
    const questionId = await this.question();
    this.tickets.knowQuestionTicket({ questionId, ticket });
    return questionId;
  }
}
