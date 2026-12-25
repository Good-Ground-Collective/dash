import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';

/** Why a link can't be used, for good. */
export type InviteRefusal = 'unknown' | 'expired' | 'used' | 'revoked';

export interface OfferedInvite {
  token: string;
  workspaceName: string;
  role: WorkspaceRole;
}

export interface NewPersonStep extends OfferedInvite {
  step: 'new-person';
  error: string | null;
  emailTaken: boolean;
}

export interface SignedInInviteStep extends OfferedInvite {
  step: 'signed-in';
  /** The email the person is signed in with. */
  account: string;
  error: string | null;
}

/** Joined, with the session still acting in another workspace. The link is spent. */
export interface JoinedStep {
  step: 'joined';
  workspaceId: string;
  workspaceName: string;
  error: string | null;
}

export interface UncheckedStep {
  step: 'unavailable';
  token: string;
}

/**
 * Where `/invite` is. The token lives only here, in page state, never in the URL or storage.
 * `enrolled` and `entered` leave the page: the first for the new person's recovery codes, the
 * second for the workspace joined.
 */
export type InviteStep =
  | { step: 'checking' }
  | NewPersonStep
  | SignedInInviteStep
  | JoinedStep
  | UncheckedStep
  | { step: InviteRefusal }
  | { step: 'enrolled' }
  | { step: 'entered' };
