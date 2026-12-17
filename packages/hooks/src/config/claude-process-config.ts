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
  })
  .transform((environment) => ({ claudePid: environment.CLAUDE_PID }));

const claudeProcessConfigPropsSchema = z.object({
  claudePid: z.int().positive().optional(),
});

export type ClaudeProcessConfigProps = z.input<
  typeof claudeProcessConfigPropsSchema
>;

/** The Claude Code process a hook runs under, which is how a hook finds the Dash tool server that session started. */
export class ClaudeProcessConfig {
  readonly claudePid: number | undefined;

  constructor(props: ClaudeProcessConfigProps) {
    this.claudePid = claudeProcessConfigPropsSchema.parse(props).claudePid;
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): ClaudeProcessConfig {
    return new ClaudeProcessConfig(environmentSchema.parse(environment));
  }
}
