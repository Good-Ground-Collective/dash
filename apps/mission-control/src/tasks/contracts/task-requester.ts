/** A person asking for work, in the workspace they are acting in. `ownerUserId` is the person asking, who need not be the one who started a task they act on, so it is never stored as an existing task's starter. */
export interface TaskRequester {
  ownerUserId: string;
  workspaceId: string;
}
