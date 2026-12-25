/** A person asking for work, in the workspace they are acting in. */
export interface TaskRequester {
  ownerUserId: string;
  workspaceId: string;
}
