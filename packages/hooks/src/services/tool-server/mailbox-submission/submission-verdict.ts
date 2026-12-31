/** What happened to a message a tool sent to Dash while the call waited. */
export type SubmissionVerdict =
  | { status: 'saved' }
  | { status: 'refused'; reason: string; issues: string[] }
  | { status: 'queued' };
