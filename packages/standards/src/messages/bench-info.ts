import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';

const tool = z.object({
  path: z.string().max(1024).describe('Where the tool is installed.'),
  version: z.string().max(100).describe('The installed version of the tool.'),
});

/** What a bench is, sent by its daemon when it starts. */
export const benchInfo = new MessageDefinition({
  kind: 'bench.info',
  version: '1.9',
  payload: z.object({
    hostname: z.string().min(1).max(256).describe("The bench's hostname."),
    os: z
      .object({
        name: z
          .string()
          .min(1)
          .max(100)
          .describe('The operating system, such as `darwin` or `linux`.'),
        version: z
          .string()
          .min(1)
          .max(100)
          .describe('The operating system version.'),
      })
      .describe('The operating system the bench runs.'),
    architecture: z
      .string()
      .min(1)
      .max(50)
      .describe('The CPU architecture, such as `arm64` or `amd64`.'),
    cpu: z
      .object({
        model: z.string().min(1).max(256).describe('The CPU model name.'),
        cores: z.int().min(1).describe('The number of logical cores.'),
      })
      .describe('The processor.'),
    memoryTotalBytes: z
      .int()
      .min(0)
      .describe('Total physical memory, in bytes.'),
    daemonVersion: z
      .string()
      .min(1)
      .max(100)
      .describe('The version of the daemon that sent this.'),
    plugins: z
      .array(
        z.object({
          id: z
            .string()
            .min(1)
            .max(200)
            .describe(
              'The plugin and its marketplace, such as `flight-rules@flight-rules`.',
            ),
          version: z
            .string()
            .min(1)
            .max(100)
            .describe('The installed version of the plugin.'),
        }),
      )
      .max(20)
      .optional()
      .describe(
        'The Claude Code plugins Dash tracks that are installed on the bench. Absent when the bench could not read them.',
      ),
    dashHooksVersion: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'The version of the `dash-hooks` package the dash-heartbeats plugin runs. Absent when none is installed or it could not be read.',
      ),
    tasks: z
      .object({
        ready: z.boolean().describe('Whether the bench can run tasks.'),
        reason: z
          .string()
          .max(500)
          .optional()
          .describe(
            'A sentence for the owner on why the bench cannot run tasks, such as `Node is missing`.',
          ),
        node: tool.optional().describe('The Node.js the runner uses.'),
        claude: tool.optional().describe('The Claude Code the runner uses.'),
        git: tool.optional().describe('The git the runner uses.'),
        chat: z
          .boolean()
          .optional()
          .describe(
            'Whether the daemon supports chat sessions. Absent from a daemon that predates chat: Mission Control offers it no chat.',
          ),
        agents: z
          .boolean()
          .optional()
          .describe(
            'Whether the daemon can run a task as an agent. Absent from a daemon that predates agents: Mission Control offers it no agent tasks.',
          ),
        personal: z
          .boolean()
          .optional()
          .describe(
            'Whether the daemon can run personal work on credentials it fetches. Absent from a daemon that predates personal work: Mission Control offers it no personal work.',
          ),
        chatSettings: z
          .boolean()
          .optional()
          .describe(
            'Whether the daemon runs a chat with the `model` and `effort` its `task.assigned` names. Absent from a daemon that predates chat settings, which ignores both.',
          ),
        jira: z
          .boolean()
          .optional()
          .describe(
            'Whether the daemon gives a run the Jira login Dash answers with. Absent from a daemon that predates it, which ignores the login.',
          ),
        sandbox: z
          .object({
            ready: z
              .boolean()
              .describe('Whether the bench can run containers.'),
            reason: z
              .string()
              .max(500)
              .optional()
              .describe(
                'A sentence for the owner on why the bench cannot run containers.',
              ),
            runtime: z
              .object({
                name: z
                  .string()
                  .min(1)
                  .max(100)
                  .describe('The container runtime, such as `OrbStack`.'),
                version: z
                  .string()
                  .min(1)
                  .max(100)
                  .describe('The version of the container runtime.'),
              })
              .optional()
              .describe('The container runtime the bench found.'),
            runsTasks: z
              .boolean()
              .optional()
              .describe(
                'Whether the daemon runs container tasks in containers. Absent: it runs them on the bench itself.',
              ),
          })
          .optional()
          .describe(
            'Whether the bench can run a task in a container. Absent: it cannot.',
          ),
      })
      .optional()
      .describe(
        'Whether the bench can run tasks, and the tools it found. Absent from a daemon that predates tasks.',
      ),
  }),
});

export type BenchInfo = z.infer<typeof benchInfo.schema>;
