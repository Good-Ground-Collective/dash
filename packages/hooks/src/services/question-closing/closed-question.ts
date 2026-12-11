import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

/** The question a closing answer settles. */
export interface ClosedQuestion {
  mailbox: SessionMailbox;
  questionId: string;
  sessionId: string;
}
