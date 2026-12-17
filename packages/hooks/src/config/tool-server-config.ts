import { homedir, tmpdir } from 'node:os';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';

const environmentSchema = z
  .object({
    CLAUDE_CODE_SESSION_ID: z
      .string()
      .min(1)
      .optional()
      .catch(undefined)
      .describe(
        'Claude Code gives a tool server the ID of the session it started in. After `/clear` it is stale, so it is only the fallback for a call whose hook added no session.',
      ),
  })
  .transform((environment) => ({
    startupSessionId: environment.CLAUDE_CODE_SESSION_ID,
  }));

const toolServerConfigPropsSchema = z.object({
  hooks: z.instanceof(HooksConfig),
  startupSessionId: z.string().min(1).optional(),
  environment: z
    .record(z.string(), z.string().optional())
    .describe(
      "The environment the server was started with, which says where the relay's configuration is.",
    ),
  homeFolder: z
    .string()
    .default(() => homedir())
    .describe(
      "The person's home folder. A working folder, checkout or temporary folder that is this folder or contains it does not count, and a value that is not an absolute path leaves `publish_artifact` with no folder at all.",
    ),
  temporaryFolders: z
    .array(z.string())
    .default(() => [tmpdir(), '/tmp'])
    .describe(
      "The system's temporary folders, which `publish_artifact` may publish from whatever the working folder is. An entry that is not an absolute path counts for nothing.",
    ),
});

export type ToolServerConfigProps = z.input<typeof toolServerConfigPropsSchema>;

/** What `dash-hooks mcp` needs to know about where it runs: the hooks' state, and the session it started in. */
export class ToolServerConfig {
  readonly hooks: HooksConfig;
  readonly startupSessionId: string | undefined;
  readonly environment: NodeJS.ProcessEnv;
  readonly homeFolder: string;
  readonly temporaryFolders: string[];

  constructor(props: ToolServerConfigProps) {
    const valid = toolServerConfigPropsSchema.parse(props);

    this.hooks = valid.hooks;
    this.startupSessionId = valid.startupSessionId;
    this.environment = valid.environment;
    this.homeFolder = valid.homeFolder;
    this.temporaryFolders = valid.temporaryFolders;
  }

  /** The session a call belongs to: the one the call names, else the one the server started in. */
  sessionFor(callSessionId: string | undefined): string | undefined {
    return callSessionId ?? this.startupSessionId;
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): ToolServerConfig {
    return new ToolServerConfig({
      hooks: HooksConfig.fromEnvironment(environment),
      startupSessionId: environmentSchema.parse(environment).startupSessionId,
      environment: { ...environment },
    });
  }
}
