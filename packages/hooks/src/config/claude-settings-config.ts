import { homedir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

const absolutePathSchema = z.string().regex(/^\//);

const environmentSchema = z
  .object({
    CLAUDE_CONFIG_DIR: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe(
        "Where Claude Code keeps the person's own settings; ignored unless absolute.",
      ),
    CLAUDE_PROJECT_DIR: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe(
        'The project folder Claude Code runs hooks for; ignored unless absolute.',
      ),
  })
  .transform((environment) => ({
    userDirectory: environment.CLAUDE_CONFIG_DIR,
    projectDirectory: environment.CLAUDE_PROJECT_DIR,
  }));

const claudeSettingsConfigPropsSchema = z.object({
  userDirectory: z
    .string()
    .startsWith('/')
    .describe(
      "The folder holding the person's own `settings.json`. Defaults to `~/.claude`.",
    )
    .default(() => path.join(homedir(), '.claude')),
  projectDirectory: z
    .string()
    .startsWith('/')
    .optional()
    .describe(
      "The project folder whose `.claude/` holds the project's settings. Left out, a hook's own working folder stands in for it.",
    ),
});

export type ClaudeSettingsConfigProps = z.input<
  typeof claudeSettingsConfigPropsSchema
>;

/** Where Claude Code keeps the settings that apply to a session. */
export class ClaudeSettingsConfig {
  readonly userDirectory: string;
  readonly projectDirectory: string | undefined;

  constructor(props: ClaudeSettingsConfigProps = {}) {
    const valid = claudeSettingsConfigPropsSchema.parse(props);

    this.userDirectory = valid.userDirectory;
    this.projectDirectory = valid.projectDirectory;
  }

  /**
   * The settings files that apply to a session, from the one that gives way to the one that wins:
   * the person's, the project's and the project's local ones. `workingDirectory` is the project
   * folder when the environment names none, and without either only the person's file is listed.
   */
  files(workingDirectory: string | undefined): string[] {
    const project = this.projectDirectory ?? workingDirectory;

    return [
      path.join(this.userDirectory, 'settings.json'),
      ...(project === undefined
        ? []
        : [
            path.join(project, '.claude', 'settings.json'),
            path.join(project, '.claude', 'settings.local.json'),
          ]),
    ];
  }

  /** Reads the process environment; a value that isn't an absolute path is ignored. */
  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): ClaudeSettingsConfig {
    return new ClaudeSettingsConfig(environmentSchema.parse(environment));
  }
}
