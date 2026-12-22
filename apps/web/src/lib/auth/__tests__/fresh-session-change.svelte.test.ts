import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { FreshSessionChangeSvelte } from '#lib/auth/fresh-session-change.svelte.ts';
import { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';

class Harness {
  readonly signIns: boolean[] = [];
  readonly refreshes: string[] = [];
  readonly change = new FreshSessionChangeSvelte({
    auth: {
      signIn: async (props) => {
        this.signIns.push(props.autofill);
      },
    },
    explain: (cause) => `explained ${String(cause)}`,
    onChanged: async () => {
      this.refreshes.push('changed');
    },
    refreshOn: new Set(['DEVICE_NOT_FOUND']),
  });

  static refused(code: string): MissionControlError {
    return new MissionControlError({ path: 'x', status: 403, code });
  }
}

describe('FreshSessionChangeSvelte running', () => {
  it('clears what was parked and refreshes when a change succeeds', async () => {
    const harness = new Harness();
    await harness.change.run(() =>
      Promise.reject(Harness.refused('SESSION_NOT_FRESH')),
    );
    expect(harness.change.pending).not.toBeNull();

    await harness.change.run(async () => undefined);

    expect(harness.change.pending).toBeNull();
    expect(harness.change.error).toBeNull();
    expect(harness.change.busy).toBe(false);
    expect(harness.refreshes).toEqual(['changed']);
  });

  it('parks a change when the session is not fresh', async () => {
    const harness = new Harness();
    const action = (): Promise<void> =>
      Promise.reject(Harness.refused('SESSION_NOT_FRESH'));

    await harness.change.run(action);

    expect(harness.change.pending).toBe(action);
    expect(harness.change.error).toBeNull();
    expect(harness.refreshes).toEqual([]);
  });

  it('clears what was parked, quietly, when the passkey prompt is dismissed', async () => {
    const harness = new Harness();
    await harness.change.run(() =>
      Promise.reject(Harness.refused('SESSION_NOT_FRESH')),
    );

    await harness.change.run(() =>
      Promise.reject(
        new PasskeyAuthError({ code: 'ERROR_CEREMONY_ABORTED', status: 0 }),
      ),
    );

    expect(harness.change.pending).toBeNull();
    expect(harness.change.error).toBeNull();
  });

  it('clears what was parked and says what went wrong for any other failure', async () => {
    const harness = new Harness();
    await harness.change.run(() =>
      Promise.reject(Harness.refused('SESSION_NOT_FRESH')),
    );
    const failure = new Error('boom');

    await harness.change.run(() => Promise.reject(failure));

    expect(harness.change.pending).toBeNull();
    expect(harness.change.error).toBe(`explained ${String(failure)}`);
    expect(harness.refreshes).toEqual([]);
  });

  it('refreshes when the device is already gone', async () => {
    const harness = new Harness();

    await harness.change.run(() =>
      Promise.reject(Harness.refused('DEVICE_NOT_FOUND')),
    );

    expect(harness.change.pending).toBeNull();
    expect(harness.change.error).not.toBeNull();
    expect(harness.refreshes).toEqual(['changed']);
  });
});

describe('FreshSessionChangeSvelte refreshOn', () => {
  it('does not refresh for a code outside refreshOn', async () => {
    const harness = new Harness();

    await harness.change.run(() =>
      Promise.reject(Harness.refused('SOMETHING_ELSE')),
    );

    expect(harness.change.error).not.toBeNull();
    expect(harness.refreshes).toEqual([]);
  });
});

describe('FreshSessionChangeSvelte retrying', () => {
  it('signs in, then retries the parked change', async () => {
    const harness = new Harness();
    let attempts = 0;
    await harness.change.run(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(Harness.refused('SESSION_NOT_FRESH'))
        : Promise.resolve();
    });

    await harness.change.confirmAndRetry();

    expect(harness.signIns).toEqual([false]);
    expect(attempts).toBe(2);
    expect(harness.change.pending).toBeNull();
    expect(harness.refreshes).toEqual(['changed']);
  });

  it('parks the original change, not a sign-in wrapper, when the retry is stale again', async () => {
    const harness = new Harness();
    const action = (): Promise<void> =>
      Promise.reject(Harness.refused('SESSION_NOT_FRESH'));
    await harness.change.run(action);

    await harness.change.confirmAndRetry();
    expect(harness.change.pending).toBe(action);

    await harness.change.confirmAndRetry();
    expect(harness.signIns).toEqual([false, false]);
    expect(harness.change.pending).toBe(action);
  });
});
