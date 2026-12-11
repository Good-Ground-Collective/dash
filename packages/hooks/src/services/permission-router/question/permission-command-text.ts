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
 * The text a person approves. A Bash command is shown verbatim, and one longer than the wire
 * allows is not shown at all, since a cut command could hide what it does. A Bash call that
 * asks to run with the sandbox off is not shown either, since the card has no way to say so.
 * Any other tool shows
 * its one main input, such as a file path or URL, or else all of its input as JSON, cut with a
 * visible marker when too long.
 */
export class PermissionCommandText {
  static readonly MAX_LENGTH = 8000;
  static readonly CUT_MARKER = '\n[input cut: too long to show]';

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

    return {
      fits: true,
      text: PermissionCommandText.cut(
        main.success ? main.data : JSON.stringify(call.toolInput, null, 2),
      ),
    };
  }

  private static cut(text: string): string {
    return text.length <= PermissionCommandText.MAX_LENGTH
      ? text
      : `${text.slice(0, PermissionCommandText.MAX_LENGTH - PermissionCommandText.CUT_MARKER.length)}${PermissionCommandText.CUT_MARKER}`;
  }
}
