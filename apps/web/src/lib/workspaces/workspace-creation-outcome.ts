/** `unswitched` means the workspace exists but the person still acts where they did. */
export type WorkspaceCreationOutcome =
  | { kind: 'switched' }
  | { kind: 'unswitched'; workspaceId: string }
  | { kind: 'failed' };
