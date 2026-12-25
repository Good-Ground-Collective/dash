import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KeeperHarness } from '#src/run/services/mission-keeper/__tests__/support/keeper-harness.ts';

const run = { runId: 'run-1' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FlightRulesMissionKeeper continuation', () => {
  it('reads the status in the task folder and prompts after one minute', async () => {
    const harness = new KeeperHarness({ readings: [{}] });

    expect(await harness.turn()).toBe('continue');

    expect(harness.commands.calls).toEqual([
      {
        command: 'flight-rules',
        args: ['mission', 'status', 'epic', '1197'],
        timeoutMs: 30_000,
        cwd: '/work/task-1',
      },
    ]);
    expect(await harness.continuesAfter(1)).toBe(true);
  });
});

describe('FlightRulesMissionKeeper back-off', () => {
  it('doubles the back-off up to 15 minutes while the next actions stay the same', async () => {
    const harness = new KeeperHarness({ readings: [{ next: ['wait-ci'] }] });

    for (const minutes of [1, 2, 4, 8, 15, 15]) {
      await harness.turn();
      expect(await harness.continuesAfter(minutes)).toBe(true);
    }
  });

  it('starts over when the next actions change', async () => {
    const harness = new KeeperHarness({
      readings: [
        { next: ['wait-ci'] },
        { next: ['wait-ci'] },
        { next: ['merge'] },
      ],
    });
    await harness.turn();
    await harness.turn();

    await harness.turn();

    expect(await harness.continuesAfter(1)).toBe(true);
  });

  it('starts over after an owner message, and drops the continuation that was due', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    await harness.turn();
    await harness.turn();

    harness.keeper.messageReceived();
    expect(await harness.continuesAfter(15)).toBe(false);
    await harness.turn();

    expect(await harness.continuesAfter(1)).toBe(true);
  });

  it('counts a failed or unreadable status read as unchanged, and never ends on it', async () => {
    const harness = new KeeperHarness({
      readings: [
        { next: ['wait-ci'], run },
        new Error('spawn flight-rules ENOENT'),
        'not json',
        { next: ['wait-ci'], run },
      ],
    });

    for (const minutes of [1, 2, 4, 8]) {
      expect(await harness.turn()).toBe('continue');
      expect(await harness.continuesAfter(minutes)).toBe(true);
    }
    expect(harness.diagnostics).toEqual([
      'Mission status failed: Error: spawn flight-rules ENOENT',
      'Mission status unreadable: the line is not valid JSON',
    ]);
  });
});

describe('FlightRulesMissionKeeper end', () => {
  it('ends when the mission is complete', async () => {
    const harness = new KeeperHarness({ readings: [{ complete: true }] });

    expect(await harness.turn()).toBe('end');
    expect(await harness.continuesAfter(15)).toBe(false);
  });

  it('ends when a run it has seen is gone, even across a failed read', async () => {
    const harness = new KeeperHarness({
      readings: [{ run }, new Error('boom'), {}],
    });

    expect(await harness.turn()).toBe('continue');
    expect(await harness.turn()).toBe('continue');
    expect(await harness.turn()).toBe('end');
  });

  it('keeps going when no run was ever seen', async () => {
    const harness = new KeeperHarness({ readings: [{}] });

    expect(await harness.turn()).toBe('continue');
    expect(await harness.turn()).toBe('continue');
  });

  it('schedules nothing from a read that a new turn overtook', async () => {
    const harness = new KeeperHarness({ readings: [{}] });

    const decision = harness.turn();
    harness.keeper.turnStarted();

    expect(await decision).toBe('wait');
    expect(await harness.continuesAfter(15)).toBe(false);
  });
});

describe('FlightRulesMissionKeeper status without a run', () => {
  it('ends on a complete mission', async () => {
    const harness = new KeeperHarness({
      readings: [{ complete: true, run: 'omitted' }],
    });

    expect(await harness.turn()).toBe('end');
  });

  it('never ends on a run it cannot see, before or after one was seen', async () => {
    const harness = new KeeperHarness({
      readings: [{ run: 'omitted' }, {}, { run }, { run: 'omitted' }],
    });

    for (const read of [1, 2, 3, 4, 5]) {
      expect(await harness.turn(), `read ${read}`).toBe('continue');
    }
    expect(harness.diagnostics).toEqual([]);
  });
});

describe('FlightRulesMissionKeeper non-zero exit', () => {
  it('ends on the complete status flight-rules printed before exiting non-zero', async () => {
    const harness = new KeeperHarness({
      readings: [{ exitCode: 1, printed: { complete: true, run } }],
    });

    expect(await harness.turn()).toBe('end');
  });

  it('counts a non-zero exit that printed no status as an unchanged failed read', async () => {
    const harness = new KeeperHarness({
      readings: [
        { next: ['wait-ci'] },
        { exitCode: 1, printed: 'error: unknown verb' },
      ],
    });
    await harness.turn();

    expect(await harness.turn()).toBe('continue');

    expect(await harness.continuesAfter(2)).toBe(true);
    expect(harness.diagnostics).toEqual([
      'Mission status unreadable: the line is not valid JSON',
    ]);
  });
});

describe('FlightRulesMissionKeeper resume without a pause', () => {
  it('leaves the continuation due as it was', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    await harness.turn();

    harness.keeper.resume();

    expect(await harness.read()).toBeNull();
    expect(await harness.continuesAfter(1)).toBe(true);
  });
});

describe('FlightRulesMissionKeeper resume', () => {
  it('adds no continuation on resume while an owner message waits to be read', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.keeper.pause();
    harness.queue.push({ text: 'Skip the last ticket', images: [] });

    harness.keeper.resume();

    expect(await harness.unread()).toBe(1);
  });

  it('continues at once on resume while a background task runs', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.backgroundTasks([{}]);
    harness.keeper.pause();

    harness.keeper.resume();

    expect(await harness.read()).not.toBeNull();
  });
});

describe('FlightRulesMissionKeeper holds', () => {
  it('sends nothing while paused, and continues at once when resumed', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    await harness.turn();
    await harness.turn();

    harness.keeper.pause();
    expect(await harness.continuesAfter(15)).toBe(false);
    expect(await harness.turn()).toBe('wait');
    expect(await harness.continuesAfter(15)).toBe(false);
    harness.keeper.resume();

    expect(await harness.read()).toMatchObject({
      origin: { kind: 'auto-continuation' },
    });
  });

  it('starts the back-off over after a resume', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    await harness.turn();
    await harness.turn();
    harness.keeper.pause();
    harness.keeper.resume();
    await harness.read();

    await harness.turn();

    expect(await harness.continuesAfter(1)).toBe(true);
  });

  it('continues at once when resumed while a turn is running', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.keeper.pause();
    harness.keeper.turnStarted();

    harness.keeper.resume();

    expect(await harness.read()).not.toBeNull();
  });

  it('adds nothing while a message waits to be read', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    await harness.turn();
    harness.queue.push({ text: 'Stop there', images: [] });

    await vi.advanceTimersByTimeAsync(5 * 60_000);

    expect(await harness.unread()).toBe(1);
  });

  it('holds the continuation while a background task runs', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.backgroundTasks([{}]);
    await harness.turn();

    expect(await harness.continuesAfter(1)).toBe(false);
    expect(await harness.continuesAfter(1)).toBe(false);
    harness.backgroundTasks([]);

    expect(await harness.continuesAfter(1)).toBe(true);
  });

  it('is not held by ambient tasks', async () => {
    const harness = new KeeperHarness({ readings: [{}] });
    harness.backgroundTasks([{ ambient: true }]);
    await harness.turn();

    expect(await harness.continuesAfter(1)).toBe(true);
  });
});
