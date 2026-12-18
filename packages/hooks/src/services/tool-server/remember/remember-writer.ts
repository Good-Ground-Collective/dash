import type { RememberCall } from '#src/services/tool-server/remember/remember-call.js';

/** Where a note is filed and who wrote it, beside what the call itself carries. */
export interface RememberWriter {
  sessionId: string;
  harness: string;
  scope: NonNullable<RememberCall['scope']>;
  repository: string | undefined;
}
