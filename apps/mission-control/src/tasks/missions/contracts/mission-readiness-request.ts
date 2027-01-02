/** Where a check's error is written, since the answer says only that it failed. */
export interface CheckFailureLog {
  error(details: { err: unknown; check: string }, message: string): void;
}

export interface MissionReadinessRequest {
  ownerUserId: string;
  workspaceId: string;
  objectiveId: string;
  agentId: string;
  repository?: string | undefined;
  benchId?: string | undefined;
  claudeTokenId?: string | undefined;
  ticketsInFlight: number;
  log: CheckFailureLog;
}
