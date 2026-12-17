import type { ArtifactStatus } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';

/** The verdict Dash wrote for one version of an artifact. */
export type ArtifactVerdict = ArtifactStatus['payload'];

/** One version of one artifact published from one session, which is what a verdict has to be for. */
export interface VerdictTarget {
  mailbox: SessionMailbox;
  sessionId: string;
  artifactId: string;
  version: number;
}

/**
 * How a wait for a verdict ended. `accepted` and `rejected` carry the inbox file that held the
 * verdict, which the waiter leaves in place. `refused` carries the refusal record in the session's
 * `artifacts/` folder, whose reason is not one of the closed problem codes, and which belongs to
 * whoever published. `timed-out` lists the files that exist for this version but are not a usable
 * verdict for it, so the caller can say they were ignored.
 */
export type VerdictOutcome =
  | { status: 'accepted'; file: string; verdict: ArtifactVerdict }
  | { status: 'rejected'; file: string; verdict: ArtifactVerdict }
  | {
      status: 'refused';
      file: string;
      reason: string;
      issues: QuestionIssue[];
    }
  | { status: 'timed-out'; unusableFiles: string[] }
  | { status: 'cancelled' };

/** A wait that ended with Dash's decision rather than the clock or a cancel. */
export type DecidedVerdict = Exclude<
  VerdictOutcome,
  { status: 'timed-out' | 'cancelled' }
>;

/** A decision that the version was not taken: Dash's rejection in the inbox, or a refusal record. */
export type RefusedVerdict = Exclude<DecidedVerdict, { status: 'accepted' }>;
