/**
 * The person a mention is for: the Dash person, the connection it was read through when it
 * came through one, and what the provider calls them. `handle` is a GitHub login or an
 * Atlassian account id, and is compared without regard to case.
 */
export interface MentionRecipient {
  userId: string;
  connectionId: string | null;
  handle: string;
}
