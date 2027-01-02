import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';

import { z } from 'zod';

const requestSchema = z
  .object({
    model: z.string(),
    stream: z.boolean().optional(),
    tools: z.array(z.object({ name: z.string().optional() })).default([]),
    output_config: z.object({ effort: z.string().optional() }).optional(),
    messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  })
  .transform(({ output_config: outputConfig, ...request }) => ({
    ...request,
    effort: outputConfig?.effort,
  }));

type MessagesRequest = z.output<typeof requestSchema>;

const stubMessagesApiPropsSchema = z.object({
  readFile: z.string().describe('The file each turn has Claude Code read.'),
});

/** What one request of the agent's own conversation asked the model for. */
export interface AgentRequest {
  model: string;
  effort: string | undefined;
}

/**
 * A Messages API on this machine, for running the real Claude Code without an account or a model.
 * Each turn of the agent is one call of the `Read` tool and then the text `done`.
 */
export class StubMessagesApi {
  /** The agent's requests so far, oldest first; those without tools are not the agent's. */
  readonly requests: AgentRequest[] = [];
  /** The content of the last user message of each of the agent's requests, in the same order. */
  readonly userContents: unknown[] = [];
  private readonly props: z.output<typeof stubMessagesApiPropsSchema>;
  private readonly server = createServer((request, response) => {
    void this.answer(request, response);
  });

  constructor(props: z.input<typeof stubMessagesApiPropsSchema>) {
    this.props = stubMessagesApiPropsSchema.parse(props);
  }

  /** Starts listening on a free local port and returns the address. */
  async start(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
    // SAFETY: a server listening on a port has an address object, not a pipe name
    const { port } = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${String(port)}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const parsed = requestSchema.safeParse(
      await json(request).catch(() => null),
    );
    if (!parsed.success || request.url?.includes('count_tokens') === true) {
      response.writeHead(404).end();
      return;
    }

    const asked = parsed.data;
    if (asked.tools.length > 0) {
      this.requests.push({
        model: asked.model,
        effort: asked.effort,
      });
      this.userContents.push(
        asked.messages.findLast(({ role }) => role === 'user')?.content,
      );
    }
    if (asked.stream !== true) {
      this.check(response, asked);
      return;
    }
    this.stream(response, asked);
  }

  /** The one-word answer to a request that does not stream, such as a check of a model. */
  private check(response: ServerResponse, { model }: MessagesRequest): void {
    response.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        id: 'msg_check',
        type: 'message',
        role: 'assistant',
        model,
        content: [{ type: 'text', text: 'done' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
    );
  }

  private stream(response: ServerResponse, asked: MessagesRequest): void {
    const reads = asked.tools.length > 0 && !this.hasToolResult(asked);
    const block = reads
      ? {
          type: 'tool_use',
          id: `toolu_${String(this.requests.length)}`,
          name: 'Read',
          input: {},
        }
      : { type: 'text', text: '' };
    const delta = reads
      ? {
          type: 'input_json_delta',
          partial_json: JSON.stringify({ file_path: this.props.readFile }),
        }
      : { type: 'text_delta', text: 'done' };
    const events = [
      {
        type: 'message_start',
        message: {
          id: `msg_${String(this.requests.length)}`,
          type: 'message',
          role: 'assistant',
          model: asked.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: block },
      { type: 'content_block_delta', index: 0, delta },
      { type: 'content_block_stop', index: 0 },
      {
        type: 'message_delta',
        delta: {
          stop_reason: reads ? 'tool_use' : 'end_turn',
          stop_sequence: null,
        },
        usage: { output_tokens: 1 },
      },
      { type: 'message_stop' },
    ];
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const event of events) {
      response.write(
        `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      );
    }
    response.end();
  }

  /** Whether the model's last answer was a tool call, so that the turn can end now. */
  private hasToolResult({ messages }: MessagesRequest): boolean {
    const last = messages.findLast(({ role }) => role === 'assistant');
    return JSON.stringify(last?.content ?? '').includes('"tool_use"');
  }
}
