/** Who started the work an agent's session is doing, so that they may answer what it asks permission for. */
export interface SessionStarters {
  /** The one person who started the workspace's work that the account's session runs, or `null` when the session runs none or it was started by more than one person. */
  starterOf(props: {
    principalId: string;
    sessionId: string;
    workspaceId: string;
  }): Promise<string | null>;
}
