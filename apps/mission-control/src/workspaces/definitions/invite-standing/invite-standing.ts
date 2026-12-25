import type { InviteState } from '#src/workspaces/contracts/workspace-invite.ts';
import {
  InviteExpiredError,
  type InviteRefusedError,
  InviteRevokedError,
  InviteUnknownError,
  InviteUsedError,
} from '#src/workspaces/errors.ts';

/** Where an invite stands: open for one redemption, or refused for one reason. */
export class InviteStanding {
  /** How long a link can be redeemed after it is made. */
  static readonly LIFETIME_MILLISECONDS = 7 * 24 * 60 * 60 * 1000;

  /** Why the invite can't be redeemed now, or `null` when it can. A used or revoked link says so even after it would have expired. */
  static refusalOf(invite: InviteState | null): InviteRefusedError | null {
    if (invite === null) {
      return new InviteUnknownError();
    }
    if (invite.usedAt !== null) {
      return new InviteUsedError();
    }
    if (invite.revokedAt !== null) {
      return new InviteRevokedError();
    }
    return invite.expiresAt.getTime() <= Date.now()
      ? new InviteExpiredError()
      : null;
  }
}
