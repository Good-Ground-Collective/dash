import {
  InMemoryTransport,
  type McpServer,
  parseJSONRPCMessage,
} from '@modelcontextprotocol/server';

import {
  McpClient,
  type McpMessage,
  mcpReplySchema,
} from '#src/__tests__/support/mcp-client/mcp-client.js';

/** Talks to an `McpServer` in this process, over a linked pair of transports, with no process or pipe in between. */
export class InMemoryMcpClient extends McpClient {
  private readonly transport: InMemoryTransport;

  private constructor(transport: InMemoryTransport) {
    super();
    this.transport = transport;
    this.transport.onmessage = (message) => {
      this.deliver(mcpReplySchema.parse(message));
    };
  }

  async close(): Promise<void> {
    await this.transport.close();
  }

  protected send(message: McpMessage): void {
    void this.transport.send(
      parseJSONRPCMessage({ jsonrpc: '2.0', ...message }),
    );
  }

  static async connect(server: McpServer): Promise<InMemoryMcpClient> {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();

    await server.connect(serverSide);
    await clientSide.start();
    return new InMemoryMcpClient(clientSide);
  }
}
