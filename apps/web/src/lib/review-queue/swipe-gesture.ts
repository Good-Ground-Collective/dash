import { z } from 'zod';

export const swipeGesturePropsSchema = z.object({
  lockDistance: z
    .number()
    .positive()
    .default(10)
    .describe(
      'How far the finger travels before the drag commits to one axis.',
    ),
  threshold: z
    .number()
    .positive()
    .default(80)
    .describe(
      'How far a horizontal drag must travel before letting go snoozes.',
    ),
  maxOffset: z
    .number()
    .positive()
    .default(120)
    .describe('The farthest the row follows the finger.'),
});

export type SwipeGestureProps = z.input<typeof swipeGesturePropsSchema>;

export type SwipePhase = 'idle' | 'undecided' | 'horizontal' | 'vertical';

/** The sideways row swipe as a state machine over touch positions. It decides which axis a drag belongs to and whether letting go snoozes; the DOM wiring lives in the row. */
export class SwipeGesture {
  private readonly lockDistance: number;
  private readonly threshold: number;
  private readonly maxOffset: number;
  private startX = 0;
  private startY = 0;
  private currentPhase: SwipePhase = 'idle';
  private currentOffset = 0;

  constructor(props: SwipeGestureProps = {}) {
    const valid = swipeGesturePropsSchema.parse(props);
    this.lockDistance = valid.lockDistance;
    this.threshold = valid.threshold;
    this.maxOffset = valid.maxOffset;
  }

  get phase(): SwipePhase {
    return this.currentPhase;
  }

  /** How far the row sits from its resting place, in pixels; negative is leftward. Zero unless the drag is horizontal. */
  get offset(): number {
    return this.currentOffset;
  }

  /** Starts tracking a finger, discarding any drag already in progress. */
  begin(point: { x: number; y: number }): void {
    this.startX = point.x;
    this.startY = point.y;
    this.currentPhase = 'undecided';
    this.currentOffset = 0;
  }

  /** Follows the finger. Past the lock distance the drag belongs to whichever axis it has travelled further on, and stays there. */
  move(point: { x: number; y: number }): void {
    if (this.currentPhase === 'idle' || this.currentPhase === 'vertical') {
      return;
    }
    const dx = point.x - this.startX;
    const dy = point.y - this.startY;
    if (this.currentPhase === 'undecided') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < this.lockDistance) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        this.currentPhase = 'vertical';
        return;
      }
      this.currentPhase = 'horizontal';
    }
    this.currentOffset = Math.max(
      -this.maxOffset,
      Math.min(dx, this.maxOffset),
    );
  }

  /** Lifts the finger. Returns whether the drag went far enough sideways to snooze, and resets the gesture. */
  end(): boolean {
    const snooze =
      this.currentPhase === 'horizontal' &&
      Math.abs(this.currentOffset) >= this.threshold;
    this.cancel();
    return snooze;
  }

  /** Drops the drag, such as when a second finger lands. */
  cancel(): void {
    this.currentPhase = 'idle';
    this.currentOffset = 0;
  }
}
