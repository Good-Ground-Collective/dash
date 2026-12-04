/** How a wait for an answer ended. `answered` carries the answer file's path and its text, which the waiter leaves in place. */
export type AnswerOutcome =
  | { status: 'answered'; file: string; content: string }
  | { status: 'timed-out' }
  | { status: 'cancelled' };
