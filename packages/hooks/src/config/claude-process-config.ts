import { z } from 'zod';

const environmentSchema = z
  .object({
    CLAUDE_PID: z
      .string()
      .regex(/^[1-9]\d{0,9}$/)
      .transform(Number)
      .optional()
      .catch(undefined)
      .describe(
        'The process ID of the Claude Code session running a hook. Left out, or not a process ID, when the hook was not started by Claude Code.',
      ),
    CLAUDE_CODE_SESSION_ATTENDED: z
      .string()
      .optional()
      .describe(
        'Claude Code sets this to `1` for a session a person attends and `0` for an unattended one such as `claude -p`, over any inherited value.',
      ),
  })
  .transform((environment) => ({
    claudePid: environment.CLAUDE_PID,
    attended: environment.CLAUDE_CODE_SESSION_ATTENDED === '1',
  }));

const claudeProcessConfigPropsSchema = z.object({
  claudePid: z.int().positive().optional(),
  attended: z.boolean().default(false),
});

export type ClaudeProcessConfigProps = z.input<
  typeof claudeProcessConfigPropsSchema
>;

/** The Claude Code process a hook runs under: how a hook finds the Dash tool server that session started, and whether a person attends the session. */
export class ClaudeProcessConfig {
  readonly claudePid: number | undefined;
  readonly attended: boolean;

  constructor(props: ClaudeProcessConfigProps) {
    const valid = claudeProcessConfigPropsSchema.parse(props);

    this.claudePid = valid.claudePid;
    this.attended = valid.attended;
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): ClaudeProcessConfig {
    return new ClaudeProcessConfig(environmentSchema.parse(environment));
  }
}
