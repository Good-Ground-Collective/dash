/**
 * The person a mention is for: the Dash person, the connection it was read through and the
 * workspace of that connection, and what the provider calls them. `handle` is a GitHub login or an
 * Atlassian account id, and is compared without regard to case.
 */
export interface MentionRecipient {
  userId: string;
  workspaceId: string;
  connectionId: string;
  handle: string;
}
