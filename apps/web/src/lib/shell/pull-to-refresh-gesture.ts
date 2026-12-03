import { z } from 'zod';

export const pullToRefreshGesturePropsSchema = z.object({
  thresholdPx: z
    .number()
    .positive()
    .default(70)
    .describe(
      'How far a downward pull must travel before letting go refreshes the page.',
    ),
  maxPullPx: z
    .number()
    .positive()
    .default(120)
    .describe(
      'The farthest the indicator follows the finger, so a long drag stops pulling it down the screen.',
    ),
});

export type PullToRefreshGestureProps = z.input<
  typeof pullToRefreshGesturePropsSchema
>;

/** One element between the touch target and the page, as far as the gesture cares. */
export interface PullAncestor {
  readonly scrollTop: number;
  readonly scrollsHorizontally: boolean;
  readonly isOverlay: boolean;
  /** Whether this element handles its own touch gestures, so a pull must not start from it. */
  readonly claimsTouch: boolean;
}

/** What the page looked like under the finger when it landed. */
export interface PullStartContext {
  readonly pageScrollTop: number;
  readonly overlayOpen: boolean;
  readonly ancestors: readonly PullAncestor[];
}

export type PullPhase = 'idle' | 'pulling' | 'armed' | 'refreshing';

export type PullOutcome = 'refresh' | 'cancel';

/** The pull-down gesture as a state machine over touch positions. It decides when a pull starts, whether it has travelled far enough, and what releasing it does; the DOM wiring lives elsewhere. */
export class PullToRefreshGesture {
  private readonly thresholdPx: number;
  private readonly maxPullPx: number;
  private startY = 0;
  private currentPhase: PullPhase = 'idle';
  private currentDistance = 0;

  constructor(props: PullToRefreshGestureProps = {}) {
    const valid = pullToRefreshGesturePropsSchema.parse(props);
    this.thresholdPx = valid.thresholdPx;
    this.maxPullPx = valid.maxPullPx;
  }

  get phase(): PullPhase {
    return this.currentPhase;
  }

  /** How far the indicator sits below its resting place, in pixels. Held at the threshold while refreshing. */
  get distance(): number {
    return this.currentDistance;
  }

  /** How close the pull is to arming a refresh, from 0 to 1. */
  get progress(): number {
    return Math.min(this.currentDistance / this.thresholdPx, 1);
  }

  /** Starts tracking a finger, unless the page is mid-refresh or the touch began somewhere a pull must not claim. Returns whether tracking began. */
  begin(props: { y: number; context: PullStartContext }): boolean {
    if (this.currentPhase !== 'idle') return false;
    if (!PullToRefreshGesture.canStart(props.context)) return false;
    this.startY = props.y;
    this.currentPhase = 'pulling';
    this.currentDistance = 0;
    return true;
  }

  /** Follows the finger. Dragging back above where it landed hands the touch back to ordinary scrolling. */
  move(y: number): void {
    if (this.currentPhase !== 'pulling' && this.currentPhase !== 'armed') {
      return;
    }
    const pulled = y - this.startY;
    if (pulled <= 0) {
      this.cancel();
      return;
    }
    this.currentDistance = Math.min(pulled, this.maxPullPx);
    this.currentPhase = pulled >= this.thresholdPx ? 'armed' : 'pulling';
  }

  /** Lifts the finger. An armed pull becomes a refresh and holds the indicator at the threshold; anything shorter springs back. */
  end(): PullOutcome {
    if (this.currentPhase === 'armed') {
      this.currentPhase = 'refreshing';
      this.currentDistance = this.thresholdPx;
      return 'refresh';
    }
    this.cancel();
    return 'cancel';
  }

  /** Drops an unfinished pull, such as when a second finger lands. A refresh already under way carries on. */
  cancel(): void {
    if (this.currentPhase === 'refreshing') return;
    this.currentPhase = 'idle';
    this.currentDistance = 0;
  }

  /** Ends the refresh once the page's loads have settled. */
  settle(): void {
    this.currentPhase = 'idle';
    this.currentDistance = 0;
  }

  private static canStart(context: PullStartContext): boolean {
    if (context.pageScrollTop > 0) return false;
    if (context.overlayOpen) return false;
    return context.ancestors.every(
      (ancestor) =>
        ancestor.scrollTop <= 0 &&
        !ancestor.scrollsHorizontally &&
        !ancestor.isOverlay &&
        !ancestor.claimsTouch,
    );
  }
}
