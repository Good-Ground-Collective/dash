import { createHash } from 'node:crypto';

import { JsonCanonicalText } from '#src/services/permission-router/tool-call/json-canonical-text.js';
import type { ToolCallInput } from '#src/services/permission-router/tool-call/tool-call-input.js';

/**
 * What identifies a tool call across the events Claude Code sends for it. `PermissionRequest` has
 * no tool call ID, so the session's agent, the tool and its whole input stand in. The working
 * directory is left out: a Bash `cd` changes it between the request and the tool's own event. Two
 * calls with the same fingerprint, whatever their directories, cannot be told apart.
 */
export class ToolCallFingerprint {
  static of(call: ToolCallInput): string {
    return createHash('sha256')
      .update(
        JsonCanonicalText.of([
          call.agentId ?? null,
          call.toolName,
          call.toolInput,
        ]),
      )
      .digest('hex');
  }
}
