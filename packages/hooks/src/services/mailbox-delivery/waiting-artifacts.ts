import path from 'node:path';

import { z } from 'zod';

import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';

export interface WaitingEnvelope {
  file: string;
  envelope: unknown;
}

const artifactEnvelopeSchema = z.object({
  kind: z.literal('agent.artifact'),
  payload: z.object({ artifactId: z.string() }),
});

const questionEnvelopeSchema = z.object({
  kind: z.literal('agent.question'),
  payload: z.object({
    artifacts: z.array(z.object({ artifactId: z.string() })).optional(),
  }),
});

/**
 * Which `agent.artifact` envelopes are waiting in each session's outbox during one delivery, and which of
 * them were rejected locally, so an `agent.question` naming an artifact that will never arrive can be
 * told apart from one whose artifact is still on its way. An artifact is identified by its session and id.
 */
export class WaitingArtifacts {
  private readonly counts = new Map<string, number>();
  private readonly rejected = new Set<string>();

  constructor(waiting: readonly WaitingEnvelope[]) {
    for (const entry of waiting) {
      const id = WaitingArtifacts.artifactId(entry);
      if (id !== undefined) {
        const key = WaitingArtifacts.key(entry.file, id);
        this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
      }
    }
  }

  /** Notes that this `agent.artifact` envelope was rejected and deleted, so it no longer waits. */
  reject(entry: WaitingEnvelope): void {
    const id = WaitingArtifacts.artifactId(entry);
    if (id !== undefined) {
      const key = WaitingArtifacts.key(entry.file, id);
      this.counts.set(key, Math.max(0, (this.counts.get(key) ?? 0) - 1));
      this.rejected.add(key);
    }
  }

  /** The ids of artifacts this `agent.question` names that were rejected and have no other envelope waiting. */
  rejectedNamedBy(entry: WaitingEnvelope): string[] {
    return WaitingArtifacts.named(entry).filter((id) => {
      const key = WaitingArtifacts.key(entry.file, id);
      return this.rejected.has(key) && !this.isWaiting(key);
    });
  }

  /** The ids, among those given, that this `agent.question` names and no envelope waits to supply. */
  unsuppliedNamedBy(entry: WaitingEnvelope, ids: readonly string[]): string[] {
    return WaitingArtifacts.named(entry).filter(
      (id) =>
        ids.includes(id) &&
        !this.isWaiting(WaitingArtifacts.key(entry.file, id)),
    );
  }

  private isWaiting(key: string): boolean {
    return (this.counts.get(key) ?? 0) > 0;
  }

  /** One issue for each of the given artifacts that this `agent.question` names, at the path that names it. */
  static missingIssues(
    entry: WaitingEnvelope,
    ids: readonly string[],
  ): QuestionIssue[] {
    return WaitingArtifacts.named(entry).flatMap((id, index) =>
      ids.includes(id)
        ? [
            {
              path: `payload.artifacts.${index}.artifactId`,
              message: 'The artifact will never arrive.',
            },
          ]
        : [],
    );
  }

  /** The envelopes with every `agent.artifact` ahead of the rest, each group in its given order, so an artifact is never posted after a question naming it. */
  static suppliersFirst(
    waiting: readonly WaitingEnvelope[],
  ): WaitingEnvelope[] {
    const suppliers = waiting.filter(
      (entry) => WaitingArtifacts.artifactId(entry) !== undefined,
    );
    const rest = waiting.filter(
      (entry) => WaitingArtifacts.artifactId(entry) === undefined,
    );
    return [...suppliers, ...rest];
  }

  private static named(entry: WaitingEnvelope): string[] {
    const parsed = questionEnvelopeSchema.safeParse(entry.envelope);
    return parsed.success
      ? (parsed.data.payload.artifacts ?? []).map(
          ({ artifactId }) => artifactId,
        )
      : [];
  }

  private static artifactId(entry: WaitingEnvelope): string | undefined {
    const parsed = artifactEnvelopeSchema.safeParse(entry.envelope);
    return parsed.success ? parsed.data.payload.artifactId : undefined;
  }

  private static key(file: string, artifactId: string): string {
    return `${path.dirname(path.dirname(file))}\0${artifactId}`;
  }
}
