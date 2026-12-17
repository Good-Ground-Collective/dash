import { McpServer } from '@modelcontextprotocol/server';
import {
  askHuman,
  getAnswer,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import {
  AskHumanTool,
  askHumanCallSchema,
} from '#src/services/tool-server/ask-human-tool.js';
import { AdvertisedToolInput } from '#src/services/tool-server/tool-input/advertised-tool-input.js';
import {
  GetAnswerTool,
  getAnswerCallSchema,
} from '#src/services/tool-server/get-answer-tool.js';
import { toolServerInstructions } from '#src/services/tool-server/tool-server-instructions.js';

const dashToolServerPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
});

export type DashToolServerProps = z.input<typeof dashToolServerPropsSchema>;

/** Both tools are marked read-only so plan mode does not prompt for them, and always loaded so they are there on the first turn. */
const toolMetadata = {
  annotations: { readOnlyHint: true },
  _meta: { 'anthropic/alwaysLoad': true },
};

/** Builds the MCP server that offers `ask_human` and `get_answer`, with the definitions from the standards package. */
export class DashToolServer {
  private readonly log: HookLog;
  private readonly askHumanTool: AskHumanTool;
  private readonly getAnswerTool: GetAnswerTool;

  constructor(props: DashToolServerProps) {
    const valid = dashToolServerPropsSchema.parse(props);

    this.log = valid.log;
    this.askHumanTool = new AskHumanTool(valid);
    this.getAnswerTool = new GetAnswerTool(valid);
  }

  /** A new server each time, since an MCP connection owns the server it is served by. */
  create(): McpServer {
    const server = new McpServer(
      { name: 'dash', version: '1.0.0' },
      {
        instructions: toolServerInstructions,
        logger: {
          debug: () => undefined,
          warn: (...args: unknown[]) => {
            this.log.notice({
              event: 'mcp',
              message: args.map(String).join(' '),
              now: new Date(),
            });
          },
        },
      },
    );

    server.registerTool(
      askHuman.name,
      {
        title: 'Ask the owner in Dash',
        description:
          'Asks the person you work for a question in Dash and returns its questionId at once, without waiting for the reply. The result says how to wait for the answer in the background.',
        inputSchema: new AdvertisedToolInput({ schema: askHumanCallSchema }),
        outputSchema: askHuman.output,
        ...toolMetadata,
      },
      (args) => this.askHumanTool.call(args),
    );
    server.registerTool(
      getAnswer.name,
      {
        title: 'Read an answer from Dash',
        description:
          'Reads the reply to a question asked with ask_human. Returns status open while nobody has settled it, or closed with the answer and its outcome. Reading leaves the answer in place, so asking again gives the same result.',
        inputSchema: new AdvertisedToolInput({ schema: getAnswerCallSchema }),
        outputSchema: getAnswer.output,
        ...toolMetadata,
      },
      (args) => this.getAnswerTool.call(args),
    );

    return server;
  }
}
