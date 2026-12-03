import type { Attachment } from 'svelte/attachments';
import { z } from 'zod';
import { SwipeGesture } from '#lib/review-queue/swipe-gesture.ts';

export const swipeToSnoozePropsSchema = z.object({
  onDrag: z
    .custom<(offset: number | null) => void>(
      (value) => value instanceof Function,
    )
    .describe(
      'Called as the row follows the finger, with null once the drag ends.',
    ),
  onSnooze: z
    .custom<(offset: number) => void>((value) => value instanceof Function)
    .describe('Called when a drag lets go past the threshold.'),
  clickGraceMs: z
    .number()
    .nonnegative()
    .default(400)
    .describe(
      'How long after a swipe the browser’s trailing click is still ignored.',
    ),
});

export type SwipeToSnoozeProps = z.input<typeof swipeToSnoozePropsSchema>;

/** Wires a row's touch events to a SwipeGesture, and keeps the click that trails a swipe from opening the row. Use it as `{@attach swipe.attach}`. */
export class SwipeToSnooze {
  private readonly gesture = new SwipeGesture();
  private readonly onDrag: (offset: number | null) => void;
  private readonly onSnooze: (offset: number) => void;
  private readonly clickGraceMs: number;
  private swipedAt = 0;

  constructor(props: SwipeToSnoozeProps) {
    const valid = swipeToSnoozePropsSchema.parse(props);
    this.onDrag = valid.onDrag;
    this.onSnooze = valid.onSnooze;
    this.clickGraceMs = valid.clickGraceMs;
  }

  readonly attach: Attachment<HTMLElement> = (element) => {
    const onStart = (event: TouchEvent): void => {
      this.swipedAt = 0;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch === undefined) {
        this.drop();
        return;
      }
      this.gesture.begin({ x: touch.clientX, y: touch.clientY });
    };

    const onMove = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch === undefined) {
        this.drop();
        return;
      }
      this.gesture.move({ x: touch.clientX, y: touch.clientY });
      this.onDrag(
        this.gesture.phase === 'horizontal' ? this.gesture.offset : null,
      );
    };

    const onEnd = (): void => {
      const wasHorizontal = this.gesture.phase === 'horizontal';
      const offset = this.gesture.offset;
      const snooze = this.gesture.end();
      this.onDrag(null);
      if (wasHorizontal) this.swipedAt = Date.now();
      if (snooze) this.onSnooze(offset);
    };

    const onCancel = (): void => {
      this.drop();
    };

    const onClick = (event: MouseEvent): void => {
      if (Date.now() - this.swipedAt > this.clickGraceMs) return;
      event.preventDefault();
      event.stopPropagation();
    };

    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: true });
    element.addEventListener('touchend', onEnd, { passive: true });
    element.addEventListener('touchcancel', onCancel, { passive: true });
    element.addEventListener('click', onClick, { capture: true });
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onCancel);
      element.removeEventListener('click', onClick, { capture: true });
    };
  };

  private drop(): void {
    this.gesture.cancel();
    this.onDrag(null);
  }
}
