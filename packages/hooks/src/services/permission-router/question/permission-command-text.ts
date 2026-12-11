import { z } from 'zod';

import type { PermissionCommandTextResult } from '#src/services/permission-router/question/permission-command-text-result.js';
import type { ToolCallInput } from '#src/services/permission-router/tool-call/tool-call-input.js';

const bashCommandSchema = z.object({ command: z.string().min(1) });

const mainInputSchema = z
  .partialRecord(
    z.enum(['command', 'file_path', 'url', 'path', 'pattern', 'query']),
    z.string().min(1),
  )
  .transform((input) => Object.values(input))
  .pipe(z.tuple([z.string()]))
  .transform(([only]) => only);

/**
 * The text a person approves. Input that does not fit the card whole is not shown at all, and the
 * prompt stays in the terminal, since a cut input could hide what the tool does. That holds for a
 * Bash command and for the input of any other tool, when its shown text is longer than the wire
 * allows. A Bash call that asks to run with the sandbox off is not shown either, since the card
 * has no way to say so. Any other tool shows its one main input, such as a file path or URL, or
 * else all of its input as JSON.
 */
export class PermissionCommandText {
  static readonly MAX_LENGTH = 8000;

  static of(
    call: Pick<ToolCallInput, 'toolName' | 'toolInput'>,
  ): PermissionCommandTextResult {
    const bash = bashCommandSchema.safeParse(call.toolInput);

    if (call.toolName === 'Bash' && bash.success) {
      return bash.data.command.length <= PermissionCommandText.MAX_LENGTH &&
        call.toolInput.dangerouslyDisableSandbox !== true
        ? { fits: true, text: bash.data.command }
        : { fits: false };
    }

    const main = mainInputSchema.safeParse(call.toolInput);
    const text = main.success
      ? main.data
      : JSON.stringify(call.toolInput, null, 2);

    return text.length <= PermissionCommandText.MAX_LENGTH
      ? { fits: true, text }
      : { fits: false };
  }
}
