import type { WaitingCredit } from '#src/services/permission-router/pending/waiting-credit.js';
import type { WaitingPermission } from '#src/services/permission-router/pending/waiting-permission.js';

/** What one session's folder holds: the live asks, credits and tokens, and the files that are stale. */
export interface FolderScan {
  asks: WaitingPermission[];
  credits: WaitingCredit[];
  tokens: string[];
  stale: string[];
}
