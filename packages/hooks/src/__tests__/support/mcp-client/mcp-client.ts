import { z } from 'zod';

import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';

/** One JSON-RPC reply from the server. */
export const mcpReplySchema = z.object({
  id: z.int().optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});

export type McpReply = z.output<typeof mcpReplySchema>;

const initializeResultSchema = z.object({
  protocolVersion: z.string(),
  serverInfo: z.object({ name: z.string(), version: z.string() }),
  instructions: z.string(),
});

const listedToolSchema = z.object({
  name: z.string(),
  description: z.string(),
  annotations: toolArgumentsSchema,
  _meta: toolArgumentsSchema,
  inputSchema: z.object({ properties: z.record(z.string(), z.json()) }),
  outputSchema: toolArgumentsSchema,
});

/** A tool as `tools/list` advertises it. */
export type ListedTool = z.output<typeof listedToolSchema>;

const toolCallResultSchema = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string() })),
  structuredContent: z.record(z.string(), z.json()).optional(),
  isError: z.boolean().optional(),
});

/** The result of a `tools/call`, as the server sent it. */
export type ToolCallResult = z.output<typeof toolCallResultSchema>;

/** A request or notification sent to the server. */
export interface McpMessage {
  id?: number;
  method: string;
  params?: ToolArguments;
}

/** The requests a test makes of an MCP server, over whatever carries them. A subclass sends messages and passes each reply to `deliver`. */
export abstract class McpClient {
  private readonly waiting = new Map<number, (reply: McpReply) => void>();
  private lastId = 0;

  async initialize(): Promise<z.output<typeof initializeResultSchema>> {
    const result = await this.request({
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '0.0.0' },
      },
      result: initializeResultSchema,
    });
    this.send({ method: 'notifications/initialized' });

    return result;
  }

  async listTools(): Promise<ListedTool[]> {
    const result = await this.request({
      method: 'tools/list',
      params: {},
      result: z.object({ tools: z.array(listedToolSchema) }),
    });

    return result.tools;
  }

  async callTool(name: string, args: ToolArguments): Promise<ToolCallResult> {
    return this.request({
      method: 'tools/call',
      params: { name, arguments: args },
      result: toolCallResultSchema,
    });
  }

  protected deliver(reply: McpReply): void {
    if (reply.id === undefined) {
      return;
    }
    const resolve = this.waiting.get(reply.id);
    this.waiting.delete(reply.id);
    resolve?.(reply);
  }

  private request<Result>(props: {
    method: string;
    params: ToolArguments;
    result: z.ZodType<Result>;
  }): Promise<Result> {
    this.lastId += 1;
    const id = this.lastId;
    const reply = new Promise<McpReply>((resolve) => {
      this.waiting.set(id, resolve);
    });

    this.send({ id, method: props.method, params: props.params });
    return reply.then((received) => props.result.parse(received.result));
  }

  protected abstract send(message: McpMessage): void;
}
