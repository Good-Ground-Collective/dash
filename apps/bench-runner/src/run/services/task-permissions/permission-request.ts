import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

/** One tool call that reached the permission check, with the task it belongs to. */
export interface PermissionRequest {
  start: StartLine;
  sessionId: string | undefined;
  toolName: string;
  input: unknown;
  toolUseId: string;
  signal: AbortSignal;
}
