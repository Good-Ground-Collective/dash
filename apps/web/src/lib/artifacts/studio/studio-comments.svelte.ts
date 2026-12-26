import { z } from 'zod';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type {
  ArtifactCommentReads,
  ArtifactCommentWrites,
} from '#lib/api/artifact-comments/http-artifact-comments.ts';
import type { ArtifactAnchor } from '#lib/artifacts/artifact-messages.ts';
import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';
import { ArtifactLiveEvents } from '#lib/artifacts/artifact-live-events.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';

export const studioCommentsSveltePropsSchema = z.object({
  initial: z
    .custom<readonly ArtifactComment[] | null | undefined>(
      (value) => value === undefined || value === null || Array.isArray(value),
    )
    .describe(
      'What the page was rendered with, `null` when Mission Control could not send them, `undefined` when they have not been read yet.',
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
  private awaitingFirstRead = $state(false);
  private sending = $state(false);
  private noteRefused = $state(false);
  private commentRefused = $state(false);
  private resolvingIds = $state.raw<ReadonlySet<string>>(new Set());
  private resolveFailedIds = $state.raw<ReadonlySet<string>>(new Set());
  private latestRequest = 0;
  /** Reads numbered up to this began before a note that has since posted or a comment that has since been resolved, so they may lack the note or list the comment open, and are dropped. */
  private staleThrough = 0;
  /** Posted notes, each with the last read that may have begun before it posted. A read no later than that may still lack the note, so the note is kept beside it. */
  private posted: { comment: ArtifactComment; through: number }[] = [];
  /** Resolved comments, each with the last read that may have begun before the resolve finished. A read no later than that may still list the comment open, so it is shown resolved. */
  private resolved: { comment: ArtifactComment; through: number }[] = [];

  constructor(props: StudioCommentsSvelteProps) {
    const valid = studioCommentsSveltePropsSchema.parse(props);
    this.artifactIds = valid.artifactIds;
    this.reads = valid.reads;
    this.writes = valid.writes;
    this.held = valid.initial ?? null;
    this.awaitingFirstRead = valid.initial === undefined;
  }

  /** `null` while Mission Control has not sent them. */
  get comments(): readonly ArtifactComment[] | null {
    return this.held;
  }

  /** Whether there is no list because Mission Control could not send one. */
  get unreadable(): boolean {
    return this.held === null && !this.awaitingFirstRead;
  }

  /** A second post is refused while this is true. */
  get posting(): boolean {
    return this.sending;
  }

  /** Whether the last general note was refused or could not be sent. */
  get noteFailed(): boolean {
    return this.noteRefused;
  }

  /** Whether the last pinned comment was refused or could not be sent. */
  get commentFailed(): boolean {
    return this.commentRefused;
  }

  /** The comments whose Resolve is waiting on Mission Control, which a second press does not repeat. */
  get resolving(): ReadonlySet<string> {
    return this.resolvingIds;
  }

  /** The comments whose last Resolve was refused or could not be sent. */
  get resolveFailed(): ReadonlySet<string> {
    return this.resolveFailedIds;
  }

  /** Forgets that the last pinned comment failed, as a new pick or a cancelled composer starts over. */
  clearCommentFailure(): void {
    this.commentRefused = false;
  }

  /** Whether a comment change on `artifactId` is Studio's to show. */
  follows(artifactId: string): boolean {
    return this.artifactIds.includes(artifactId);
  }

  /** Reads the comments again whenever Mission Control says one of these artifacts' comments changed, and whenever the stream opens, the first time included: the stream does not replay, so a change between the page's read and the subscription would otherwise go unseen. Returns the function that stops following. */
  follow(stream: LiveEventStream): () => void {
    return stream.subscribe({
      definition: ArtifactLiveEvents.COMMENTS_CHANGED,
      onEvent: ({ artifactId }) => {
        if (this.follows(artifactId)) void this.refresh();
      },
      onOpen: () => void this.refresh(),
    });
  }

  /** Reads every artifact's comments again. A list that was asked for before a later refresh, or before a note that has since posted, is dropped, so it cannot bring back an older list. A list asked for while a note was posting or a comment was being resolved is kept, with the note added if the list does not have it yet and the comment shown resolved. */
  async refresh(): Promise<void> {
    const request = ++this.latestRequest;
    try {
      const lists = await Promise.all(
        this.artifactIds.map((artifactId) => this.reads.list({ artifactId })),
      );
      if (request !== this.latestRequest || request <= this.staleThrough) {
        return;
      }
      this.held = this.withLocalWrites({ listed: lists.flat(), request });
      this.awaitingFirstRead = false;
    } catch {
      this.awaitingFirstRead = false;
    }
  }

  /** Posts a general note on `version`. Resolves whether Mission Control took it, which is when the note is in the list. */
  postNote(props: {
    artifactId: string;
    version: number;
    body: string;
  }): Promise<boolean> {
    return this.post({
      kind: 'note',
      send: () => this.writes.postNote(props),
    });
  }

  /** Posts a comment pinned to an element of `variantKey` on `version`. Resolves whether Mission Control took it, which is when the comment is in the list and pinned under its number. */
  postPinned(props: {
    artifactId: string;
    version: number;
    variantKey: string;
    body: string;
    anchor: ArtifactAnchor;
  }): Promise<boolean> {
    return this.post({
      kind: 'pinned',
      send: () => this.writes.postPinned(props),
    });
  }

  /** Posts a comment pinned to a passage of the document variant `variantKey` on `version`. Resolves whether Mission Control took it, which is when the comment is in the list and marked under its number. */
  postPassage(props: {
    artifactId: string;
    version: number;
    variantKey: string;
    body: string;
    textAnchor: ArtifactTextAnchor;
  }): Promise<boolean> {
    return this.post({
      kind: 'pinned',
      send: () => this.writes.postPassage(props),
    });
  }

  /** Marks a comment resolved. Resolves whether Mission Control took it, which is when the list shows it resolved. */
  async resolve(props: {
    artifactId: string;
    commentId: string;
  }): Promise<boolean> {
    if (this.resolvingIds.has(props.commentId)) return false;
    this.resolvingIds = new Set(this.resolvingIds).add(props.commentId);
    this.resolveFailedIds = this.without(
      this.resolveFailedIds,
      props.commentId,
    );
    try {
      const startedAt = this.latestRequest;
      const resolved = await this.writes.resolve(props);
      this.staleThrough = Math.max(this.staleThrough, startedAt);
      this.resolved = [
        ...this.resolved.filter(({ comment }) => comment.id !== resolved.id),
        { comment: resolved, through: this.latestRequest },
      ];
      this.held = (this.held ?? []).map((comment) =>
        comment.id === resolved.id ? resolved : comment,
      );
      this.posted = this.posted.map((entry) =>
        entry.comment.id === resolved.id
          ? { ...entry, comment: resolved }
          : entry,
      );
      return true;
    } catch {
      this.resolveFailedIds = new Set(this.resolveFailedIds).add(
        props.commentId,
      );
      return false;
    } finally {
      this.resolvingIds = this.without(this.resolvingIds, props.commentId);
    }
  }

  private without(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
    const next = new Set(ids);
    next.delete(id);
    return next;
  }

  private async post(props: {
    kind: 'note' | 'pinned';
    send: () => Promise<ArtifactComment>;
  }): Promise<boolean> {
    if (this.sending) return false;
    this.sending = true;
    this.noteRefused = false;
    this.commentRefused = false;
    try {
      const startedAt = this.latestRequest;
      const posted = await props.send();
      this.staleThrough = Math.max(this.staleThrough, startedAt);
      this.posted = [
        ...this.posted,
        { comment: posted, through: this.latestRequest },
      ];
      const others = (this.held ?? []).filter(({ id }) => id !== posted.id);
      this.held = [...others, posted];
      return true;
    } catch {
      if (props.kind === 'note') this.noteRefused = true;
      else this.commentRefused = true;
      return false;
    } finally {
      this.sending = false;
    }
  }

  /** `listed` with each local write it may not have caught up with yet: posted notes it lacks are added, and comments resolved here are shown resolved. A write leaves once a read that began after it finished returns, since that read speaks for it. */
  private withLocalWrites(props: {
    listed: readonly ArtifactComment[];
    request: number;
  }): readonly ArtifactComment[] {
    this.resolved = this.resolved.filter(
      ({ through }) => props.request <= through,
    );
    const listed = props.listed.map(
      (comment) =>
        this.resolved.find((entry) => entry.comment.id === comment.id)
          ?.comment ?? comment,
    );
    const { request } = props;
    this.posted = this.posted.filter(
      ({ comment, through }) =>
        request <= through && !listed.some(({ id }) => id === comment.id),
    );
    return [...listed, ...this.posted.map(({ comment }) => comment)];
  }
}
