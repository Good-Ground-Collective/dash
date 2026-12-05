import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

/** Sends a card's draft to the agent that asked, and settles what the card shows once Mission Control has answered. */
export interface QuestionSender {
  /** Sends the draft's answers. The card leaves the stack when they are taken, says how the question ended when it had already closed, and otherwise keeps the draft and offers Retry. Never rejects. Does nothing while a send is in flight. */
  send(props: { question: OpenQuestion; draft: QuestionDraft }): Promise<void>;
}
