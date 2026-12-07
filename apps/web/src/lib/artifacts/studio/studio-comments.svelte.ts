import { z } from 'zod';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type {
  ArtifactCommentReads,
  ArtifactCommentWrites,
} from '#lib/api/artifact-comments/http-artifact-comments.ts';

export const studioCommentsSveltePropsSchema = z.object({
  initial: z
    .custom<readonly ArtifactComment[] | null>(
      (value) => value === null || Array.isArray(value),
    )
    .describe(
      'What the page was rendered with, `null` when Mission Control could not send them.',
    ),
  artifactIds: z
    .array(z.uuid())
    .describe('The artifacts of the question, whose comments Studio lists.'),
  reads: z.custom<ArtifactCommentReads>(
    (value) => value instanceof Object && 'list' in value,
  ),
  writes: z.custom<ArtifactCommentWrites>(
    (value) => value instanceof Object && 'postNote' in value,
  ),
});

export type StudioCommentsSvelteProps = z.input<
  typeof studioCommentsSveltePropsSchema
>;

/** The comments on a question's artifacts as Studio's rail lists them, kept current by reading them again when Mission Control says they changed. A read that fails leaves the list as it was. Read the properties inside a reactive scope. */
export class StudioCommentsSvelte {
  private readonly artifactIds: readonly string[];
  private readonly reads: ArtifactCommentReads;
  private readonly writes: ArtifactCommentWrites;
  private held = $state.raw<readonly ArtifactComment[] | null>(null);
  private sending = $state(false);
  private refused = $state(false);
  private latestRequest = 0;

  constructor(props: StudioCommentsSvelteProps) {
    const valid = studioCommentsSveltePropsSchema.parse(props);
    this.artifactIds = valid.artifactIds;
    this.reads = valid.reads;
    this.writes = valid.writes;
    this.held = valid.initial;
  }

  /** `null` while Mission Control has not sent them. */
  get comments(): readonly ArtifactComment[] | null {
    return this.held;
  }

  /** A second `postNote` is refused while this is true. */
  get posting(): boolean {
    return this.sending;
  }

  /** Whether the last note was refused or could not be sent. */
  get noteFailed(): boolean {
    return this.refused;
  }

  /** Whether a comment change on `artifactId` is Studio's to show. */
  follows(artifactId: string): boolean {
    return this.artifactIds.includes(artifactId);
  }

  /** Reads every artifact's comments again. A list that was asked for before a later refresh or a posted note is dropped, so it cannot bring back an older list. */
  async refresh(): Promise<void> {
    const request = ++this.latestRequest;
    try {
      const lists = await Promise.all(
        this.artifactIds.map((artifactId) => this.reads.list({ artifactId })),
      );
      if (request !== this.latestRequest) return;
      this.held = lists.flat();
    } catch {
      return;
    }
  }

  /** Posts a general note on `version`. Resolves whether Mission Control took it, which is when the note is in the list. */
  async postNote(props: {
    artifactId: string;
    version: number;
    body: string;
  }): Promise<boolean> {
    if (this.sending) return false;
    this.sending = true;
    this.refused = false;
    try {
      const posted = await this.writes.postNote(props);
      this.latestRequest++;
      const others = (this.held ?? []).filter(({ id }) => id !== posted.id);
      this.held = [...others, posted];
      return true;
    } catch {
      this.refused = true;
      return false;
    } finally {
      this.sending = false;
    }
  }
}
