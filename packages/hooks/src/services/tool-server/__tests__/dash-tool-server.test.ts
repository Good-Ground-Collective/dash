import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InMemoryMcpClient } from '#src/__tests__/support/mcp-client/in-memory-mcp-client.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { DashToolServer } from '#src/services/tool-server/dash-tool-server.js';
import { toolServerInstructions } from '#src/services/tool-server/tool-server-instructions.js';

let scratch: ToolServerScratch;
let client: InMemoryMcpClient;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  const server = new DashToolServer({
    config: scratch.config({ startupSessionId: 'startup-session' }),
    log: scratch.log,
  });
  client = await InMemoryMcpClient.connect(server.create());
});

afterEach(async () => {
  await client.close();
  await scratch.remove();
});

describe('DashToolServer', () => {
  it('offers ask_human, get_answer and publish_artifact, read-only and always loaded', async () => {
    await client.initialize();

    const tools = await client.listTools();

    expect(
      tools.map(({ name, annotations, _meta }) => ({
        name,
        annotations,
        _meta,
      })),
    ).toEqual(
      ['ask_human', 'get_answer', 'publish_artifact'].map((name) => ({
        name,
        annotations: { readOnlyHint: true },
        _meta: { 'anthropic/alwaysLoad': true },
      })),
    );
  });
});

describe('DashToolServer advertising the inputs', () => {
  it('advertises the fields a hook fills in beside each tool input from the standards package', async () => {
    await client.initialize();

    const tools = await client.listTools();

    expect(
      tools.map(({ name, inputSchema }) => ({
        name,
        fields: Object.keys(inputSchema.properties),
      })),
    ).toEqual([
      {
        name: 'ask_human',
        fields: [
          'links',
          'artifacts',
          'context',
          'questions',
          'blocking',
          'sessionId',
          'agentId',
          'cwd',
        ],
      },
      {
        name: 'get_answer',
        fields: ['questionId', 'sessionId', 'agentId', 'cwd'],
      },
      {
        name: 'publish_artifact',
        fields: [
          'title',
          'widths',
          'links',
          'addresses',
          'kind',
          'audience',
          'path',
          'variants',
          'artifactId',
          'sessionId',
          'agentId',
          'cwd',
        ],
      },
    ]);
  });
});

describe('DashToolServer instructions and refusals', () => {
  it('sends the server instructions, which fit in the 4,096 characters Claude Code reads', async () => {
    const { instructions } = await client.initialize();

    expect(instructions).toBe(toolServerInstructions);
    expect(instructions.length).toBeLessThanOrEqual(4_096);
  });

  it("lets a tool report every problem of a call instead of the server's one-line refusal", async () => {
    await client.initialize();

    const result = await client.callTool('get_answer', {});

    expect(result).toEqual(
      ToolServerScratch.refusal({
        tool: 'get_answer',
        problems: [
          'questionId: Invalid input: expected string, received undefined',
        ],
      }),
    );
  });
});
