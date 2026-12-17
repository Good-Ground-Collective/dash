import { type ChildProcess, spawn } from 'node:child_process';

import { z } from 'zod';

import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import {
  McpClient,
  type McpMessage,
  mcpReplySchema,
} from '#src/__tests__/support/mcp-client/mcp-client.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';

const mcpStdioClientPropsSchema = z.object({
  child: z.custom<ChildProcess>(),
});

/**
 * Talks to a real `dash-hooks mcp` process over its stdin and stdout, the way Claude Code does.
 * Every line the server writes to stdout is kept, so a test can check that it is all protocol.
 */
export class McpStdioClient extends McpClient {
  readonly stdoutLines: string[] = [];
  stderr = '';

  private readonly child: ChildProcess;
  private readonly exited: Promise<number | null>;
  private partialLine = '';

  private constructor(props: z.input<typeof mcpStdioClientPropsSchema>) {
    super();
    this.child = mcpStdioClientPropsSchema.parse(props).child;
    this.exited = new Promise((resolve) => {
      this.child.on('exit', resolve);
    });
    this.child.stdout?.on('data', (chunk: Buffer) => {
      this.read(chunk.toString());
    });
    this.child.stderr?.on('data', (chunk: Buffer) => {
      this.stderr += chunk.toString();
    });
  }

  /** The server's process ID. */
  get pid(): number | undefined {
    return this.child.pid;
  }

  /** Closes the server's input, as Claude Code does when a session ends, and waits for it to exit. */
  async stop(): Promise<number | null> {
    this.child.stdin?.end();
    return this.exited;
  }

  /** Ends the server if a test failed before it stopped it. Only this client's own process is signalled. */
  kill(signal: NodeJS.Signals = 'SIGTERM'): void {
    this.child.kill(signal);
  }

  /** Sends the server `signal` and waits for it to exit; the code is `null` when the signal killed it. */
  async endWith(signal: NodeJS.Signals): Promise<number | null> {
    this.kill(signal);
    return this.exited;
  }

  protected send(message: McpMessage): void {
    this.child.stdin?.write(
      `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`,
    );
  }

  private read(text: string): void {
    const lines = (this.partialLine + text).split('\n');
    this.partialLine = lines.pop() ?? '';

    for (const line of lines) {
      this.stdoutLines.push(line);
      const reply = jsonLineSchema.pipe(mcpReplySchema).safeParse(line);

      if (reply.success) {
        this.deliver(reply.data);
      }
    }
  }

  /** Starts the server with only the scratch environment, so it can't reach the real state, the real relay configuration or a real session. */
  static start(props: {
    stateDirectory: string;
    mailboxRoot: string;
    env?: Record<string, string>;
  }): McpStdioClient {
    return new McpStdioClient({
      child: spawn(process.execPath, [...HookProcess.ARGS, 'mcp'], {
        env: HookProcess.env(props.stateDirectory, {
          AGENTIC_STATE_DIR: props.mailboxRoot,
          ...props.env,
        }),
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    });
  }
}
