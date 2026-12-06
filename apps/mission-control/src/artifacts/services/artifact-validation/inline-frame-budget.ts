import { z } from 'zod';

import { MarkupReadError } from '#src/artifacts/services/artifact-validation/markup-read-error.ts';

const maxDepth = 8;
const lengthMultiple = 4;

const inlineFrameBudgetPropsSchema = z.object({
  documentLength: z.number().int().nonnegative(),
});

/**
 * What reading the inline frames (`srcdoc`) of one uploaded document may cost, shared by every frame inside it however deep. Each frame's document is read whole, and a frame inside it is read again inside that, so without one shared limit a chain of frames would cost its depth times its size. Frames may nest a few deep and hold, together, a few times the upload's own length; past that the document is reported as unreadable.
 */
export class InlineFrameBudget {
  private remaining: number;
  private depth = 0;

  constructor(props: z.input<typeof inlineFrameBudgetPropsSchema>) {
    const parsed = inlineFrameBudgetPropsSchema.parse(props);
    this.remaining = parsed.documentLength * lengthMultiple;
  }

  /** Runs `read` on the document `srcdoc` holds as one frame deeper, charging its length to the budget. */
  readFrame<T>(srcdoc: string, read: () => T): T {
    if (this.depth >= maxDepth) {
      throw new MarkupReadError(
        `it nests inline frames (srcdoc) more than ${maxDepth} deep`,
      );
    }
    if (srcdoc.length > this.remaining) {
      throw new MarkupReadError(
        `its inline frames (srcdoc) hold more than ${lengthMultiple} times its own length to read`,
      );
    }

    this.remaining -= srcdoc.length;
    this.depth += 1;
    try {
      return read();
    } finally {
      this.depth -= 1;
    }
  }
}
