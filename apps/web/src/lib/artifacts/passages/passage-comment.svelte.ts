import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';
import type { PinReport } from '#lib/artifacts/comment-picker.svelte.ts';
import type { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';

/** A passage of a document a person selected in a frame: which variant's frame it is in, the version that document showed, which a comment on it belongs to even if the frame has since reloaded, the passage's text anchor, and its box in the frame's viewport, where the comment form is placed beside it. */
export interface SelectedPassage {
  variantKey: string;
  version: number;
  textAnchor: ArtifactTextAnchor;
  box: { x: number; y: number; width: number; height: number };
}

/** Commenting on a passage of a document: the passage selected now, offered for a comment, the one a comment is being written on, and what each frame reported about the passages it was asked to mark. It stores no comments: the frames, the form and Mission Control do that, and `postPending` hands the comment to the comments store to send. Read the properties inside a reactive scope. */
export class PassageCommentSvelte {
  private offered = $state.raw<SelectedPassage | null>(null);
  private composing = $state.raw<SelectedPassage | null>(null);
  private reports = $state.raw<ReadonlyMap<string, PinReport>>(new Map());
  private clears = $state(0);

  /** The passage selected in a frame and not yet commented on, `null` when none. */
  get selection(): SelectedPassage | null {
    return this.offered;
  }

  /** The passage a comment is being written on, `null` when none. */
  get pending(): SelectedPassage | null {
    return this.composing;
  }

  /** Whether Escape has something here to end. */
  get active(): boolean {
    return this.offered !== null || this.composing !== null;
  }

  /** The numbers of the comments any frame says it could not find its passage for. */
  get detached(): ReadonlySet<number> {
    return new Set(
      [...this.reports.values()].flatMap((report) => report.detached),
    );
  }

  /** Changes each time the frames' own selection should be dropped, so the frame that holds it hears of it once. */
  get clearTick(): number {
    return this.clears;
  }

  /** Records the passage a frame reports selected. While a comment is being written on another passage, a new selection is left alone. */
  select(passage: SelectedPassage): void {
    if (this.composing === null) this.offered = passage;
  }

  /** The frame of `variantKey` says nothing is selected in it now. */
  release(variantKey: string): void {
    if (this.offered?.variantKey === variantKey) this.offered = null;
  }

  /** Starts a comment on the selected passage. */
  begin(): void {
    if (this.offered === null) return;
    this.composing = this.offered;
    this.offered = null;
  }

  /** Drops the selected passage and the comment being written, and has the frames drop their selection. */
  cancel(): void {
    this.offered = null;
    this.composing = null;
    this.clears += 1;
  }

  /** Handles Escape: it closes the comment form first, then the offer. Returns whether it had something to end. */
  escape(): boolean {
    const had = this.active;
    if (had) this.cancel();
    return had;
  }

  /** Posts `body` as a comment on the pending passage through `comments`, then drops it if it posted. A post that fails after the form was cancelled or another began leaves no failure behind, since the form now showing is not the one that failed. Resolves whether Mission Control took it, `false` with no passage. */
  async postPending(props: {
    comments: StudioCommentsSvelte;
    artifactId: string;
    body: string;
  }): Promise<boolean> {
    const passage = this.composing;
    if (passage === null) return false;
    const taken = await props.comments.postPassage({
      artifactId: props.artifactId,
      version: passage.version,
      variantKey: passage.variantKey,
      body: props.body,
      textAnchor: passage.textAnchor,
    });
    if (taken && this.composing === passage) this.cancel();
    else if (!taken && this.composing !== passage) {
      props.comments.clearCommentFailure();
    }
    return taken;
  }

  /** Records what the frame of `variantKey` reported after it was sent its passages, replacing its earlier report. */
  report(props: { variantKey: string; report: PinReport }): void {
    this.reports = new Map(this.reports).set(props.variantKey, props.report);
  }

  /** Forgets what the frame of `variantKey` reported, and the passage selected in it, because it loaded another document or left the screen. */
  forget(variantKey: string): void {
    this.release(variantKey);
    if (!this.reports.has(variantKey)) return;
    const next = new Map(this.reports);
    next.delete(variantKey);
    this.reports = next;
  }
}
