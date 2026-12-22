import { z } from 'zod';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
import {
  QuestionClosingWording,
  type QuestionClosingLine,
} from '#lib/questions/answering/closing/question-closing-wording.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import { PermissionClockSvelte } from '#lib/questions/permission/permission-clock.svelte.ts';
import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';
import { QuestionWording } from '#lib/questions/question-wording.ts';

export const questionCardClosingPropsSchema = z.object({
  card: z
    .custom<() => OpenQuestion | undefined>(
      (value) => value instanceof Function,
    )
    .describe('The card on show now, read inside a reactive scope'),
  draft: z
    .custom<() => QuestionDraft | undefined>(
      (value) => value instanceof Function,
    )
    .describe('The draft answer behind that card'),
  closings: z.custom<QuestionClosings>(
    (value) => value instanceof Object && 'closing' in value,
  ),
});

export type QuestionCardClosingProps = z.input<
  typeof questionCardClosingPropsSchema
>;

/**
 * How the card on show says it is no longer waiting for an answer: closed somewhere else, or a permission ask whose time ran out. Read the properties inside a reactive scope, and call `start` from an effect so a permission card's clock ticks.
 */
export class QuestionCardClosingSvelte {
  private readonly card: () => OpenQuestion | undefined;
  private readonly draft: () => QuestionDraft | undefined;
  private readonly closings: QuestionClosings;
  private readonly clock = new PermissionClockSvelte();

  constructor(props: QuestionCardClosingProps) {
    const valid = questionCardClosingPropsSchema.parse(props);
    this.card = valid.card;
    this.draft = valid.draft;
    this.closings = valid.closings;
  }

  /** Whether the card is a permission ask. */
  get asksPermission(): boolean {
    return this.card()?.ask.permission !== undefined;
  }

  /** The time a permission card counts down against. */
  get now(): Date {
    return this.clock.now;
  }

  /** The line for a card that is closed or expired, or `null` while it is open. */
  get closing(): QuestionClosingLine | null {
    const card = this.card();
    if (card === undefined) return null;
    const agent = QuestionWording.agent(card);
    const { permission } = card.ask;
    const closed = this.closings.closing(card.ask.questionId);
    if (closed !== null) {
      return QuestionClosingWording.of({
        closed: closed.state,
        reason: closed.reason,
        agent,
        permissionAsk: permission !== undefined,
      });
    }
    const expired =
      permission !== undefined &&
      PermissionExpiry.isPast({
        expiresAt: permission.expiresAt,
        now: this.clock.now,
      });
    return expired
      ? QuestionClosingWording.expired({
          agent,
          sendState: this.draft()?.sendState ?? 'idle',
        })
      : null;
  }

  /** Starts the clock of a permission card, and returns the function that stops it. Does nothing for another card. */
  start(): () => void {
    if (!this.asksPermission) return () => undefined;
    return this.clock.start();
  }
}
