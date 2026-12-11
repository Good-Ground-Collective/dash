/** What the hook prints so Claude Code allows or denies the tool without showing its dialog. It never carries `updatedPermissions`, so no permission setting changes. */
export interface PermissionRequestOutput {
  hookSpecificOutput: {
    hookEventName: 'PermissionRequest';
    decision: { behavior: 'allow' } | { behavior: 'deny'; message: string };
  };
}
