/** A test asked the harness to take a person out of a workspace they aren't in. */
export class MembershipUnknownError extends Error {
  override name = 'MembershipUnknownError';

  constructor(props: { userId: string; workspaceId: string }) {
    super(`${props.userId} is not in workspace ${props.workspaceId}`);
  }
}
