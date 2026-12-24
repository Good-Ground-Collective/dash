import { setImmediate } from 'node:timers/promises';

import type { HookInput } from '@anthropic-ai/claude-agent-sdk/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputLine } from '#src/protocol/contracts/output-line.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { LineStepMessages } from '#src/run/services/step-messages/line-step-messages.ts';

const toolInput: HookInput = {
  hook_event_name: 'PostToolUse',
  session_id: 'session-1',
  transcript_path: '/work/transcript.jsonl',
  cwd: '/work/task-1',
  tool_name: 'Read',
  tool_input: {},
  tool_response: {},
  tool_use_id: 'toolu_1',
};

/** Step messages on a recorded writer, with the steps it has let go counted. */
class Steps {
  readonly lines: OutputLine[] = [];
  released = 0;
  readonly messages = new LineStepMessages({
    writer: { write: (line) => this.lines.push(line) },
    timeoutMs: runnerConfig.stepMessagesTimeoutMs,
  });

  /** Runs the clock on and lets a released step's hook return. */
  async after(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await setImmediate();
  }

  end(
    input: HookInput = toolInput,
    signal = new AbortController().signal,
  ): void {
    void this.messages
      .afterStep(input, 'toolu_1', { signal })
      .then((output) => {
        expect(output).toEqual({});
        this.released += 1;
      });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LineStepMessages at a step', () => {
  it('asks once after a main-session tool and holds the step until answered', async () => {
    const steps = new Steps();

    steps.end();
    await steps.after(0);

    expect(steps.lines).toEqual([
      { type: 'messages.wanted', mode: 'once', askId: 1 },
    ]);
    expect(steps.released).toBe(0);
    steps.messages.answered(1);
    await steps.after(0);
    expect(steps.released).toBe(1);
  });

  it('asks nothing and holds nothing after a subagent tool', async () => {
    const steps = new Steps();

    steps.end({ ...toolInput, agent_id: 'agent-7' });
    await steps.after(0);

    expect(steps.lines).toEqual([]);
    expect(steps.released).toBe(1);
  });

  it('lets the step go after 3 seconds with no answer', async () => {
    const steps = new Steps();

    steps.end();
    await steps.after(2_999);
    expect(steps.released).toBe(0);
    await steps.after(1);

    expect(steps.released).toBe(1);
  });

  it('lets go only the step an answer is for', async () => {
    const steps = new Steps();
    steps.end();
    steps.end();

    steps.messages.answered(2);
    await steps.after(0);

    expect(steps.released).toBe(1);
  });

  it('holds a step through an idle answer and a late one', async () => {
    const steps = new Steps();
    steps.end();
    await steps.after(3_000);
    steps.end();

    steps.messages.answered();
    steps.messages.answered(1);
    await steps.after(0);

    expect(steps.released).toBe(1);
  });

  it('lets the step go when the SDK gives up on the hook', async () => {
    const steps = new Steps();
    const controller = new AbortController();
    steps.end(toolInput, controller.signal);

    controller.abort();
    await steps.after(0);

    expect(steps.released).toBe(1);
  });
});

describe('LineStepMessages between turns', () => {
  it('asks in idle mode', () => {
    const steps = new Steps();

    steps.messages.askWhileIdle();

    expect(steps.lines).toEqual([{ type: 'messages.wanted', mode: 'idle' }]);
  });
});
