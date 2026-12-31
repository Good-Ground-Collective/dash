import { readFile } from 'node:fs/promises';

import { agentReport } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  type HookedReportInput,
  ReportFixtures,
} from '#src/__tests__/support/report-fixtures/report-fixtures.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';

let scratch: ToolServerScratch;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  await scratch.state.installBenchService();
});

afterEach(async () => {
  await scratch.remove();
});

class Filed {
  /** Makes the call and returns the one report it wrote, checked against the message's schema. */
  static async report(call: HookedReportInput) {
    await scratch
      .reportIssueTool({ waitLimitMs: 0 })
      .call(ReportFixtures.args(call), undefined);

    const [envelope, ...others] = await scratch.outboxEnvelopes(
      ReportFixtures.SESSION,
    );
    expect(others).toEqual([]);
    return agentReport.schema.parse(envelope);
  }

  static async packageVersion(): Promise<string> {
    const file = new URL('../../../../../package.json', import.meta.url);

    return z
      .object({ version: z.string() })
      .parse(JSON.parse(await readFile(file, 'utf8'))).version;
  }
}

describe('ReportIssueTool checking a call', () => {
  it('lists every problem and writes nothing', async () => {
    const reply = await scratch
      .reportIssueTool({ waitLimitMs: 0 })
      .call(
        ReportFixtures.args({ sessionId: ReportFixtures.SESSION }),
        undefined,
      );

    expect(reply).toMatchObject({ isError: true });
    for (const field of ['kind', 'area', 'summary', 'details']) {
      expect(reply.content[0].text).toContain(`- ${field}: `);
    }
    expect(await scratch.outboxNames(ReportFixtures.SESSION)).toEqual([]);
  });

  it('writes nothing for a call that names no session when the server has none', async () => {
    const reply = await scratch.reportIssueTool({ waitLimitMs: 0 }).call(
      ReportFixtures.args({
        kind: 'problem',
        area: 'dash',
        summary: 'No session.',
        details: 'No session.',
      }),
      undefined,
    );

    expect(reply).toMatchObject({ isError: true });
    expect(await scratch.outboxNames(ReportFixtures.SESSION)).toEqual([]);
  });
});

describe('ReportIssueTool filling in what the call leaves out', () => {
  it('files a report from a session with no mission or task, leaving out what is unknown', async () => {
    const report = await Filed.report(ReportFixtures.problem());

    expect(report.payload).toEqual({
      sessionId: ReportFixtures.SESSION,
      harness: 'claude-code',
      dashHooksVersion: await Filed.packageVersion(),
      kind: 'problem',
      area: 'sandbox',
      summary: 'The install takes ten minutes.',
      details: 'pnpm install downloads every package on each run.',
    });
  });

  it('carries the sub-agent and the optional fields of the call', async () => {
    const report = await Filed.report(
      ReportFixtures.problem({
        agentId: 'agent-1',
        agentType: 'general-purpose',
        component: 'flight-rules:execute-work',
        workaround: 'Ran it twice.',
        suggestion: 'Cache the store.',
      }),
    );

    expect(report.payload).toMatchObject({
      agentId: 'agent-1',
      agentType: 'general-purpose',
      component: 'flight-rules:execute-work',
      workaround: 'Ran it twice.',
      suggestion: 'Cache the store.',
    });
  });

  it('names the repository of the checkout and never sends the working folder', async () => {
    const cwd = await scratch.repository({
      name: 'checkout',
      branch: 'main',
      remote: 'https://github.com/owner/name.git',
    });

    const report = await Filed.report(ReportFixtures.problem({ cwd }));

    expect(report.payload.repository).toBe('owner/name');
    expect(JSON.stringify(report)).not.toContain(scratch.state.directory);
  });

  it('leaves out a repository name the message cannot hold, and still files', async () => {
    const cwd = await scratch.repository({
      name: 'checkout',
      branch: 'main',
      remote: '/srv/My Repos/name',
    });

    const report = await Filed.report(ReportFixtures.problem({ cwd }));

    expect(report.payload).not.toHaveProperty('repository');
  });
});

describe('ReportIssueTool in a task', () => {
  it.each([
    ['its sandbox', { taskId: 'task-1', sandbox: 'container' }],
    ['no sandbox when the bench states none', { taskId: 'task-1' }],
  ])('carries the task and %s', async (_case, task) => {
    await scratch.remove();
    scratch = new ToolServerScratch(task);
    await scratch.state.installBenchService();

    const { payload } = await Filed.report(ReportFixtures.problem());

    expect({ taskId: payload.taskId, sandbox: payload.sandbox }).toEqual(task);
  });
});
