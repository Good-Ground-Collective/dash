import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';

/** How a wait for an answer ended. `answered` carries the answer file's path and its text, which the waiter leaves in place. `refused` carries the same for a question Dash refused, with the issues the file names. */
export type AnswerOutcome =
  | { status: 'answered'; file: string; content: string }
  | {
      status: 'refused';
      file: string;
      content: string;
      issues: QuestionIssue[];
    }
  | { status: 'timed-out' }
  | { status: 'cancelled' };
