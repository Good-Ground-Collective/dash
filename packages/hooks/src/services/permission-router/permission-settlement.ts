import type { PermissionRequestOutput } from '#src/services/permission-router/decision/permission-request-output.js';

/** How an ask ended: what to print, if Dash decided, and the withdrawal file the hook wrote, if it withdrew. */
export interface PermissionSettlement {
  output: PermissionRequestOutput | undefined;
  withdrawal: string | undefined;
}
