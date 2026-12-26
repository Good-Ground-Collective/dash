import { z } from 'zod';
import type { NeedsYouFeed } from '#lib/needs-you/live-needs-you.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';
import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import type { SendHaptic } from '#lib/questions/answering/sending/send-haptic.ts';
import type { QuestionSender } from '#lib/questions/answering/sending/question-sender.ts';

export const feedQuestionSenderPropsSchema = z.object({
  feed: z.custom<Pick<NeedsYouFeed, 'answer'>>(
    (value) => value instanceof Object && 'answer' in value,
  ),
  closings: z.custom<QuestionClosings>(
    (value) => value instanceof Object && 'markSent' in value,
  ),
  haptic: z.custom<SendHaptic>(
    (value) => value instanceof Object && 'confirmSent' in value,
  ),
});

export type FeedQuestionSenderProps = z.input<
  typeof feedQuestionSenderPropsSchema
>;

/** Sends through the Needs you feed, which takes the question off the list once Mission Control accepts the answer. A question the viewer may not answer is never sent. A permission ask goes only with a decision, and never once it has expired: the card then closes as Expired without asking Mission Control. */
export class FeedQuestionSender implements QuestionSender {
  private readonly feed: Pick<NeedsYouFeed, 'answer'>;
  private readonly closings: QuestionClosings;
  private readonly haptic: SendHaptic;

  constructor(props: FeedQuestionSenderProps) {
    const valid = feedQuestionSenderPropsSchema.parse(props);
    this.feed = valid.feed;
    this.closings = valid.closings;
    this.haptic = valid.haptic;
  }

  async send(props: {
    question: OpenQuestion;
    draft: QuestionDraft;
  }): Promise<void> {
    const { question, draft } = props;
    if (draft.sendState === 'sending') return;
    const { questionId } = question.ask;

    if (!question.ask.mayAnswer) return;

    if (this.lacksDecision({ question, draft })) return;

    if (this.hasExpired(question)) {
      this.recordExpiryClose(questionId);
      return;
    }

    draft.beginSend();
    this.closings.markSent(questionId);
    try {
      await this.feed.answer({
        question,
        answers: draft.answers(),
        decision: draft.decision ?? undefined,
      });
      draft.endSend();
      this.haptic.confirmSent();
    } catch (error) {
      if (error instanceof QuestionClosedAnswerError) {
        this.closings.recordClosed({ questionId, state: error.closed });
        draft.endSend();
        return;
      }
      this.closings.unmarkSent(questionId);
      draft.failSend();
    }
  }

  private lacksDecision(props: {
    question: OpenQuestion;
    draft: QuestionDraft;
  }): boolean {
    return (
      props.question.ask.permission !== undefined &&
      props.draft.decision === null
    );
  }

  private hasExpired(question: OpenQuestion): boolean {
    const { permission } = question.ask;
    return (
      permission !== undefined &&
      PermissionExpiry.isPast({
        expiresAt: permission.expiresAt,
        now: new Date(),
      })
    );
  }

  private recordExpiryClose(questionId: string): void {
    this.closings.recordClosed({
      questionId,
      state: { outcome: 'withdrawn', answeredIn: null },
    });
  }
}
