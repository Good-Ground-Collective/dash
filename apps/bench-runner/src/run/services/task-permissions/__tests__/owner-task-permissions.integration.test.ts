import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import { DashMailbox } from '#src/run/__tests__/support/dash-mailbox.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { ScriptStep } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const starts = new StartLines();
const lineTypeSchema = z.object({ type: z.string() });
let dash: DashMailbox;

beforeEach(async () => {
  dash = await DashMailbox.create();
});

afterEach(async () => {
  await dash.remove();
});

class MailboxRuns {
  static harness(steps: ScriptStep[]): TaskHarness {
    return new TaskHarness({
      query: new ScriptedQuery({ steps }),
      mailboxRoot: dash.root,
    });
  }

  static start(overrides: Parameters<StartLines['text']>[0] = {}): string {
    return starts.text({
      deadline: new Date(Date.now() + 3_600_000).toISOString(),
      ...overrides,
    });
  }

  static types(harness: TaskHarness): string[] {
    return harness.stdoutLines.map(
      (line) => lineTypeSchema.parse(JSON.parse(line)).type,
    );
  }

  static result(harness: TaskHarness) {
    return resultLineSchema.parse(JSON.parse(harness.stdoutLines.at(-1) ?? ''));
  }

  static async answerPrompt(behavior: 'allow' | 'deny'): Promise<void> {
    const [question] = await dash.untilEnvelopes('agent.question');
    await dash.answer({ questionId: question?.id ?? '', behavior });
  }

  static async decideArtifact(verdict: 'accept' | 'refuse'): Promise<void> {
    const [artifact] = await dash.untilEnvelopes('agent.artifact');
    const target = {
      artifactId: String(artifact?.payload['artifactId']),
      version: 1,
    };
    await (verdict === 'accept' ? dash.accept(target) : dash.refuse(target));
  }
}

const promptThenAnswer: ScriptStep[] = [
  { yield: fixtures.init({}) },
  { call: { toolName: 'Bash', input: { command: 'ls' } } },
  { yield: fixtures.success({ result: 'The answer.' }) },
];

describe('AgentTaskRun on a mailbox', () => {
  it('prints waiting and settled for a prompt answered Allow, then the artifact, then the result', async () => {
    const harness = MailboxRuns.harness(promptThenAnswer);
    harness.send(MailboxRuns.start());

    const done = harness.run();
    await MailboxRuns.answerPrompt('allow');
    await MailboxRuns.decideArtifact('accept');

    expect(await done).toBe(0);
    expect(MailboxRuns.types(harness)).toEqual([
      'ready',
      'session',
      'permission.waiting',
      'permission.settled',
      'artifact',
      'result',
    ]);
    const result = MailboxRuns.result(harness);
    expect(result).toMatchObject({ outcome: 'done', answer: 'The answer.' });
    expect(result.artifactId).toEqual(
      (await dash.envelopes('agent.artifact'))[0]?.payload['artifactId'],
    );
    expect(result.version).toBe(1);
  });

  it('fails with artifact_refused when Dash refuses the document', async () => {
    const harness = MailboxRuns.harness([
      { yield: fixtures.success({ result: 'The answer.' }) },
    ]);
    harness.send(MailboxRuns.start());

    const done = harness.run();
    await MailboxRuns.decideArtifact('refuse');

    expect(await done).toBe(1);
    const result = MailboxRuns.result(harness);
    expect(result).toMatchObject({
      outcome: 'failed',
      failureCode: 'artifact_refused',
    });
    expect(result.errors.join(' ')).toContain('artifact_refused');
    expect(MailboxRuns.types(harness).at(-2)).toBe('artifact');
  });
});

describe('AgentTaskRun stopped while a prompt is open', () => {
  it('withdraws the prompt and ends cancelled when the owner cancels', async () => {
    const harness = MailboxRuns.harness(promptThenAnswer);
    harness.send(MailboxRuns.start());

    const done = harness.run();
    await dash.untilEnvelopes('agent.question');
    harness.send('{"type":"cancel","reason":"owner"}');

    expect(await done).toBe(3);
    expect(MailboxRuns.result(harness).outcome).toBe('cancelled');
    expect(MailboxRuns.types(harness).slice(-3)).toEqual([
      'permission.waiting',
      'permission.settled',
      'result',
    ]);
    expect(await dash.envelopes('agent.answer')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ outcome: 'withdrawn' }),
      }),
    ]);
  });

  it('withdraws the prompt and ends timed_out at the time limit', async () => {
    const harness = MailboxRuns.harness(promptThenAnswer);
    harness.send(MailboxRuns.start({ timeLimitMs: 300 }));

    const code = await harness.run();

    expect(code).toBe(3);
    expect(MailboxRuns.result(harness).outcome).toBe('timed_out');
    expect(await dash.envelopes('agent.answer')).toHaveLength(1);
  });
});
