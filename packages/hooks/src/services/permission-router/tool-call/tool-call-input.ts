import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { JsonValue } from '#src/services/permission-router/tool-call/json-value.js';

const textSchema = z.string().min(1).optional().catch(undefined);

/**
 * The parts of a `PermissionRequest`, `PostToolUse` or `PostToolUseFailure` stdin that name one
 * tool call. The shared hook input keeps only some of `tool_input`; this keeps all of it, since
 * the person must see, and a later event must match, the whole input. `reason` is whatever the
 * harness said about why it asks, when it said anything.
 */
export const toolCallInputSchema = jsonLineSchema
  .pipe(
    z.looseObject({
      session_id: z.string().min(1),
      agent_id: textSchema,
      tool_name: z.string().min(1),
      tool_input: z.record(z.string(), z.json()).optional().catch(undefined),
      cwd: z.string().min(1),
      reason: textSchema,
    }),
  )
  .transform((input) => {
    const noInput: Record<string, JsonValue> = {};

    return {
      sessionId: input.session_id,
      agentId: input.agent_id,
      toolName: input.tool_name,
      toolInput: input.tool_input ?? noInput,
      cwd: input.cwd,
      reason: input.reason,
    };
  });

export type ToolCallInput = z.output<typeof toolCallInputSchema>;
