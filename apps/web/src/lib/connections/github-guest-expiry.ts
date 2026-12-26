const warnDays = 14;
const dayMs = 24 * 60 * 60 * 1000;

/** What to tell a person about a token that will stop working, or already has. */
export interface GithubGuestExpiryWarning {
  kind: 'soon' | 'expired';
  message: string;
  /** What someone who may manage connections does about it. */
  remedy: string;
}

/** The warning on a guest token, from two weeks before GitHub stops accepting it. */
export class GithubGuestExpiry {
  /** Null for a token that never expires or has more than 14 days left. Past the day, the token no longer works; before it, the warning counts whole days left, rounding up. */
  static warning(props: {
    expiresAt: string | null;
    now?: Date;
  }): GithubGuestExpiryWarning | null {
    if (props.expiresAt === null) {
      return null;
    }
    const left =
      new Date(props.expiresAt).getTime() - (props.now ?? new Date()).getTime();
    if (left <= 0) {
      return {
        kind: 'expired',
        message:
          'This token has expired, so Dash can no longer read the organization.',
        remedy:
          'Create a new token, remove this organization and add it again with the new token.',
      };
    }
    const days = Math.ceil(left / dayMs);
    if (days > warnDays) {
      return null;
    }
    return {
      kind: 'soon',
      message: `This token expires in ${days === 1 ? '1 day' : `${String(days)} days`}.`,
      remedy:
        'Before then, create a new token, remove this organization and add it again with the new token.',
    };
  }
}
