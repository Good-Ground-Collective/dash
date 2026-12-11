import { createHash } from 'node:crypto';

import { JsonCanonicalText } from '#src/services/permission-router/tool-call/json-canonical-text.js';
import type { ToolCallInput } from '#src/services/permission-router/tool-call/tool-call-input.js';

/**
 * What identifies a tool call across the events Claude Code sends for it. `PermissionRequest` has
 * no tool call ID, so the session's agent, the tool, its whole input and the working directory
 * stand in. Two calls with the same fingerprint cannot be told apart.
 */
export class ToolCallFingerprint {
  static of(call: ToolCallInput): string {
    return createHash('sha256')
      .update(
        JsonCanonicalText.of([
          call.agentId ?? null,
          call.toolName,
          call.toolInput,
          call.cwd,
        ]),
      )
      .digest('hex');
  }
}
