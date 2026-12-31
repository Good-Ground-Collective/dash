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
  it('offers ask_human, get_answer, publish_artifact, remember, recall, add_service and report_issue, read-only and always loaded', async () => {
    await client.initialize();

    const tools = await client.listTools();

    expect(
      tools.map(({ name, annotations, _meta }) => ({
        name,
        annotations,
        _meta,
      })),
    ).toEqual(
      [
        'ask_human',
        'get_answer',
        'publish_artifact',
        'remember',
        'recall',
        'add_service',
        'report_issue',
      ].map((name) => ({
        name,
        annotations: { readOnlyHint: true },
        _meta: { 'anthropic/alwaysLoad': true },
      })),
    );
  });
});

const hookedFields = ['sessionId', 'agentId', 'agentType', 'cwd'];

const advertised: [string, string[]][] = [
  [
    'ask_human',
    ['links', 'artifacts', 'actions', 'context', 'questions', 'blocking'],
  ],
  ['get_answer', ['questionId']],
  [
    'publish_artifact',
    [
      'title',
      'widths',
      'links',
      'addresses',
      'kind',
      'audience',
      'path',
      'variants',
      'artifactId',
    ],
  ],
  [
    'remember',
    [
      'kind',
      'question',
      'choice',
      'reason',
      'whatBroke',
      'tried',
      'fixed',
      'area',
      'note',
      'usefulWhen',
      'whereThingsStand',
      'next',
      'ticket',
      'replaces',
      'scope',
    ],
  ],
  ['recall', ['kind']],
  ['add_service', ['service', 'reason']],
  [
    'report_issue',
    [
      'kind',
      'area',
      'component',
      'summary',
      'details',
      'workaround',
      'suggestion',
    ],
  ],
];

describe('DashToolServer advertising the inputs', () => {
  it.each(advertised)(
    'advertises the fields a hook fills in beside the %s input from the standards package',
    async (name, fields) => {
      await client.initialize();

      const tool = (await client.listTools()).find(
        (offered) => offered.name === name,
      );

      expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual([
        ...fields,
        ...hookedFields,
      ]);
    },
  );
});

describe('DashToolServer instructions and refusals', () => {
  it('sends the server instructions, which fit in the 4,096 characters Claude Code reads', async () => {
    const { instructions } = await client.initialize();

    expect(instructions).toBe(toolServerInstructions);
    expect(instructions.length).toBeLessThanOrEqual(4_096);
    expect(instructions).toContain('report_issue');
  });

  it('answers add_service outside a task with a result its output schema accepts', async () => {
    await client.initialize();

    const result = await client.callTool('add_service', {
      service: 'redis',
      reason: 'A cache test.',
    });

    expect(result).toMatchObject({
      structuredContent: { status: 'refused', reason: 'not-a-task' },
    });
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
