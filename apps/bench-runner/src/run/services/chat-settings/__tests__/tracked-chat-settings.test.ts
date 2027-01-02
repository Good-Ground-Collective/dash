import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { AttachedSettings } from '#src/run/services/chat-settings/__tests__/support/attached-settings.ts';

const limitMs = runnerConfig.chatSettingsTimeoutMs;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedChatSettings differences', () => {
  it('sends only what differs from what is in use', async () => {
    const { settings, calls } = new AttachedSettings({
      start: { model: 'opus', effort: 'low' },
    }).attach();

    await settings.apply(undefined, Date.now());
    await settings.apply({ model: 'opus', effort: 'low' }, Date.now());
    await settings.apply({ effort: 'high' }, Date.now());
    await settings.apply({ model: 'haiku', effort: 'high' }, Date.now());

    expect(calls).toEqual([{ effortLevel: 'high' }, { model: 'haiku' }]);
  });

  it('goes back to the default for null, once', async () => {
    const { settings, calls } = new AttachedSettings({
      start: { model: 'opus', effort: 'low' },
    }).attach();

    await settings.apply({ model: null, effort: null }, Date.now());
    await settings.apply({ model: null, effort: null }, Date.now());

    expect(calls).toEqual([{ model: undefined }, { effortLevel: null }]);
  });

  it('takes a new chat with no model or effort to be on the defaults', async () => {
    const { settings, calls } = new AttachedSettings().attach();

    await settings.apply({ model: null, effort: null }, Date.now());

    expect(calls).toEqual([]);
  });

  it('sends a null model to a resumed chat whose model is not known', async () => {
    const { settings, calls } = new AttachedSettings({
      start: { resumeSessionId: 'session-1' },
    }).attach();

    await settings.apply({ model: null }, Date.now());

    expect(calls).toEqual([{ model: undefined }]);
  });
});

describe('TrackedChatSettings before the session exists', () => {
  it('puts what was asked in the session options', async () => {
    const { settings } = new AttachedSettings({
      start: { model: 'opus', effort: 'low' },
    });

    await settings.apply({ model: 'haiku' }, Date.now());

    expect(settings.startOptions({ model: 'opus', cwd: '/w' })).toEqual({
      cwd: '/w',
      model: 'haiku',
      effort: 'low',
    });
  });

  it('leaves a default out of the session options', async () => {
    const { settings } = new AttachedSettings({
      start: { model: 'opus', effort: 'low' },
    });

    await settings.apply({ model: null, effort: null }, Date.now());

    expect(settings.startOptions({ model: 'opus', effort: 'low' })).toEqual({});
  });
});

describe('TrackedChatSettings failures', () => {
  it('sends a refused model again, and applies the effort beside it', async () => {
    const { settings, calls, diagnostics } = new AttachedSettings({
      onSettings: (call) =>
        'model' in call
          ? Promise.reject(new Error('no such model'))
          : Promise.resolve(),
    }).attach();

    await settings.apply({ model: 'nope', effort: 'high' }, Date.now());
    await settings.apply({ model: 'nope', effort: 'high' }, Date.now());

    expect(calls).toEqual([
      { model: 'nope' },
      { effortLevel: 'high' },
      { model: 'nope' },
    ]);
    expect(diagnostics).toEqual([
      'Changing the model failed: Error: no such model',
      'Changing the model failed: Error: no such model',
    ]);
  });

  it('waits one limit for all the changes of a message, and no more for the same', async () => {
    const { settings, calls, diagnostics } = new AttachedSettings({
      onSettings: () => new Promise<void>(() => undefined),
    }).attach();
    const done = vi.fn();

    void settings
      .apply({ model: 'opus', effort: 'high' }, Date.now())
      .then(done);
    await vi.advanceTimersByTimeAsync(limitMs);
    expect(done).toHaveBeenCalled();
    await settings.apply({ model: 'opus', effort: 'high' }, Date.now());

    expect(calls).toHaveLength(2);
    expect(diagnostics).toEqual([
      'A message has waited 2000 ms for its settings; delivering it without an answer',
    ]);
  });
});

describe('TrackedChatSettings late refusals', () => {
  it('forgets a value whose change is refused after the limit', async () => {
    const first = Promise.withResolvers<void>();
    const { settings, calls } = new AttachedSettings({
      onSettings: () => first.promise,
    }).attach();

    const applying = settings.apply({ model: 'opus' }, Date.now());
    await vi.advanceTimersByTimeAsync(limitMs);
    await applying;
    first.reject(new Error('late refusal'));
    await vi.advanceTimersByTimeAsync(0);
    const again = settings.apply({ model: 'opus' }, Date.now());
    await vi.advanceTimersByTimeAsync(limitMs);
    await again;

    expect(calls).toHaveLength(2);
  });

  it('keeps a later value when an overtaken change is refused', async () => {
    const first = Promise.withResolvers<void>();
    const answers = [first.promise];
    const { settings, calls } = new AttachedSettings({
      onSettings: () => answers.shift() ?? Promise.resolve(),
    }).attach();

    const applying = settings.apply({ model: 'opus' }, Date.now());
    await vi.advanceTimersByTimeAsync(limitMs);
    await applying;
    await settings.apply({ model: 'haiku' }, Date.now());
    first.reject(new Error('late refusal'));
    await vi.advanceTimersByTimeAsync(0);
    await settings.apply({ model: 'haiku' }, Date.now());

    expect(calls).toHaveLength(2);
  });
});
