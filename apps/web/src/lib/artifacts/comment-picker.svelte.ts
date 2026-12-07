import type { ArtifactAnchor } from '#lib/artifacts/artifact-messages.ts';
import type { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';

/** The element a person picked in a frame, which variant's frame it is in, and the version that document showed, which the comment on it belongs to even if the frame has since reloaded. */
export interface PickedElement {
  variantKey: string;
  version: number;
  anchor: ArtifactAnchor;
}

/** What a frame says of the pins it was asked to draw. */
export interface PinReport {
  attached: readonly number[];
  detached: readonly number[];
}

/** Where the person's attention goes when a pin or a thread is selected: the other one scrolls into view. `tick` makes selecting the same one twice count twice. */
export interface CommentFocus {
  target: 'thread' | 'pin';
  number: number;
  tick: number;
}

/** Picking an element to comment on, and following its comment as pins in the frames and threads in the rail. It holds whether picker mode is on, the element just picked, what each frame reported about its pins, and which pin or thread was last selected. It stores no comments itself: the frames, the composer and Mission Control do that, and `postPick` hands the pick to the comments store to send. Read the properties inside a reactive scope. */
export class CommentPickerSvelte {
  private on = $state(false);
  private picked = $state.raw<PickedElement | null>(null);
  private reports = $state.raw<ReadonlyMap<string, PinReport>>(new Map());
  private focused = $state.raw<CommentFocus | null>(null);
  private ticks = 0;

  /** Whether picker mode is on, in every visible frame. */
  get pickerOn(): boolean {
    return this.on;
  }

  /** The element picked and not yet commented on or cancelled, `null` when none. */
  get pending(): PickedElement | null {
    return this.picked;
  }

  /** Whether Escape has something here to end, so the sheet leaves itself alone. */
  get active(): boolean {
    return this.on || this.picked !== null;
  }

  /** The numbers of the comments any frame says it could not find an element for. */
  get detached(): ReadonlySet<number> {
    return new Set(
      [...this.reports.values()].flatMap((report) => report.detached),
    );
  }

  /** The pin or thread selected last, `null` before any. */
  get focus(): CommentFocus | null {
    return this.focused;
  }

  turnOn(): void {
    this.on = true;
  }

  /** Ends picker mode and drops an element picked but not commented on. */
  turnOff(): void {
    this.on = false;
    this.picked = null;
  }

  toggle(): void {
    if (this.on) this.turnOff();
    else this.turnOn();
  }

  /** Records what a frame picked. A pick that arrives after picker mode ended is ignored. */
  pick(element: PickedElement): void {
    if (this.on) this.picked = element;
  }

  /** Drops the picked element, leaving picker mode as it was. */
  cancel(): void {
    this.picked = null;
  }

  /** Drops the picked element only while `element` is still it, so a comment that finishes posting after a newer pick leaves that pick alone. */
  cancelPick(element: PickedElement): void {
    if (this.picked === element) this.picked = null;
  }

  /** Posts `body` as a comment on the pending pick through `comments`, then drops that pick if it posted. A post that fails after the pick was cancelled or replaced leaves no failure behind, since the composer now showing is not the one that failed. Resolves whether Mission Control took it, `false` with no pick. */
  async postPick(props: {
    comments: StudioCommentsSvelte;
    artifactId: string;
    body: string;
  }): Promise<boolean> {
    const picked = this.picked;
    if (picked === null) return false;
    const taken = await props.comments.postPinned({
      artifactId: props.artifactId,
      version: picked.version,
      variantKey: picked.variantKey,
      body: props.body,
      anchor: picked.anchor,
    });
    if (taken) this.cancelPick(picked);
    else if (this.picked !== picked) props.comments.clearCommentFailure();
    return taken;
  }

  /** Handles Escape, from the keyboard or relayed by a frame: it closes the composer first, then ends picker mode. Returns whether it had something to end. */
  escape(): boolean {
    if (this.picked !== null) {
      this.picked = null;
      return true;
    }
    if (this.on) {
      this.on = false;
      return true;
    }
    return false;
  }

  /** Handles Escape relayed by a frame. A frame with its picker on ends it on Escape itself, so this ends picker mode and any pending pick to keep Dash's control in step with the frame. Returns whether it had something to end. */
  escapeFromFrame(): boolean {
    const had = this.active;
    this.turnOff();
    return had;
  }

  /** Records what the frame of `variantKey` reported after it was sent its pins, replacing its earlier report. */
  report(props: { variantKey: string; report: PinReport }): void {
    this.reports = new Map(this.reports).set(props.variantKey, props.report);
  }

  /** Forgets what the frame of `variantKey` reported, because it loaded another document or left the screen, and has not reported on what it shows now. */
  forget(variantKey: string): void {
    if (!this.reports.has(variantKey)) return;
    const next = new Map(this.reports);
    next.delete(variantKey);
    this.reports = next;
  }

  /** Scrolls the rail to the thread numbered `number`, as a click on its pin does. */
  focusThread(number: number): void {
    this.ticks += 1;
    this.focused = { target: 'thread', number, tick: this.ticks };
  }

  /** Scrolls the frame to the pin numbered `number`, as selecting its thread does. */
  focusPin(number: number): void {
    this.ticks += 1;
    this.focused = { target: 'pin', number, tick: this.ticks };
  }
}
