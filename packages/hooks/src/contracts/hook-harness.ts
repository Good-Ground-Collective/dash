import { z } from 'zod';

/** The agent harnesses `dash-hooks` can run under, chosen only by the `--harness` flag and never guessed from a payload. */
export const hookHarnessSchema = z
  .enum(['claude-code', 'codex'])
  .describe('The harness that runs the hook; defaults to `claude-code`.');

export type HookHarness = z.output<typeof hookHarnessSchema>;
