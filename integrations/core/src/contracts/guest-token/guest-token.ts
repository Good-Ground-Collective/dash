import type { InspectedGuestToken } from '#src/contracts/guest-token/guest-token-records.ts';

/**
 * Asks the provider what a person’s own token may do in one organization, so Dash can check
 * it before storing it. Rejects with `GuestTokenRejectedError` when the provider refuses the
 * token, `GuestOrganizationNotFoundError` when no such organization is visible to it, and
 * `GuestTokenUnavailableError` when the provider gives no usable answer.
 */
export interface GuestTokenInspector {
  inspect(props: {
    organization: string;
    token: string;
  }): Promise<InspectedGuestToken>;
}
