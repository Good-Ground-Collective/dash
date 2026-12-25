/** The ways a review can lack the permission to post, worded once for the refusal of a post and the review state that predicts it. */
export class PullReviewPermissionWording {
  /** The account or organization that owns the repository, which the wording names. */
  static ownerOf(target: { repository: string }): string {
    return target.repository.split('/')[0] ?? target.repository;
  }

  /** The reviewer has linked no GitHub account. */
  static loginNotLinked(): string {
    return 'No GitHub account linked.';
  }

  /** The App is installed on `owner` without write access to pull requests. */
  static installation(owner: string): string {
    return `The Dash GitHub App can't write pull requests in ${owner}. An organization owner can grant Pull requests: write.`;
  }

  /** The guest token for `owner` was added by somebody other than the reviewer. */
  static guestTokenNotYours(owner: string): string {
    return `Only the person who added the token for ${owner} can review with it.`;
  }

  /** The guest token the person added for `owner` posts as an account other than the one they linked. */
  static tokenLoginMismatch(props: {
    owner: string;
    tokenLogin: string;
    linkedLogin: string;
  }): string {
    return `The token for ${props.owner} posts as @${props.tokenLogin}, not @${props.linkedLogin}.`;
  }

  /** The guest token the person gave for `owner` can't post reviews. */
  static guestToken(owner: string): string {
    return `Your guest token for ${owner} can't post reviews. Check it has the repo scope and is authorized for ${owner} single sign-on, then remove it in Settings and add it again.`;
  }
}
