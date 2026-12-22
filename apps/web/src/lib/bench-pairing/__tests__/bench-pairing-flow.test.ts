import { describe, expect, it } from 'vitest';
import type { PairingLookup } from '#lib/api/bench-pairing/bench-pairing-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';
import type { ReviewStep } from '#lib/bench-pairing/bench-pairing-flow.ts';
import { FakeBenchPairing, FakeSignIns } from './support/fake-bench-pairing.ts';

const waiting: PairingLookup = {
  userCode: 'KXQF-7HPM',
  status: 'pending',
  expiresAt: new Date('2026-11-30T12:15:00.000Z'),
};

const review: ReviewStep = { step: 'review', pairing: waiting, error: null };

const staleSession = new MissionControlError({
  path: 'approve',
  status: 403,
  code: 'SESSION_NOT_FRESH',
});

describe('BenchPairingFlow looking a code up', () => {
  it('sends the normalized code and moves on to name the bench', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });

    const step = await pairing.flow().findCode('kxqf-7hpm');

    expect(step).toEqual({ step: 'review', pairing: waiting, error: null });
    expect(pairing.looked).toEqual(['KXQF7HPM']);
  });

  it('asks for the code again without calling Mission Control when it can’t be a code', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });

    const step = await pairing.flow().findCode('KXQF');

    expect(step).toEqual({
      step: 'code',
      error: 'Enter the 8 characters the bench shows, such as KXQF-7HPM.',
    });
    expect(pairing.looked).toEqual([]);
  });

  it('says so when no bench is waiting with the code', async () => {
    const pairing = new FakeBenchPairing({
      lookup: new MissionControlError({
        path: 'lookup',
        status: 404,
        code: 'BENCH_PAIRING_CODE_UNKNOWN',
      }),
    });

    const step = await pairing.flow().findCode('KXQF-7HPM');

    expect(step).toMatchObject({
      step: 'code',
      error: expect.stringContaining('No bench is waiting'),
    });
  });

  it('won’t approve a code that was already decided', async () => {
    const pairing = new FakeBenchPairing({
      lookup: { ...waiting, status: 'approved' },
    });

    const step = await pairing.flow().findCode('KXQF-7HPM');

    expect(step).toEqual({
      step: 'code',
      error: 'That code was already approved or denied.',
    });
  });
});

describe('BenchPairingFlow approving', () => {
  it('approves the bench with the harness update choice as made', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });

    const step = await pairing.flow().approve(review, {
      benchId: ' mac-studio ',
      harnessUpdate: true,
      tasks: true,
    });

    expect(step).toEqual({
      step: 'approved',
      benchId: 'mac-studio',
      harnessUpdate: true,
      tasks: true,
    });
    expect(pairing.approved).toEqual([
      {
        userCode: 'KXQF-7HPM',
        benchId: 'mac-studio',
        harnessUpdate: true,
        tasks: true,
      },
    ]);
  });

  it('keeps the person on the review, with a reason, when the bench ID isn’t a slug', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });

    const step = await pairing.flow().approve(review, {
      benchId: 'mac studio',
      harnessUpdate: false,
      tasks: false,
    });

    expect(step).toEqual({
      step: 'review',
      pairing: waiting,
      error: 'Use letters, digits, dots, dashes and underscores.',
    });
    expect(pairing.approved).toEqual([]);
  });
});

describe('BenchPairingFlow approving when Mission Control refuses', () => {
  it('asks for a passkey sign-in when the session is too old, keeping the choice', async () => {
    const pairing = new FakeBenchPairing({
      lookup: waiting,
      approve: staleSession,
    });

    const step = await pairing.flow().approve(review, {
      benchId: 'mac-studio',
      harnessUpdate: true,
      tasks: true,
    });

    expect(step).toEqual({
      step: 'reauth',
      pairing: waiting,
      choice: { benchId: 'mac-studio', harnessUpdate: true, tasks: true },
      error: null,
    });
  });

  it('shows another refusal on the review', async () => {
    const pairing = new FakeBenchPairing({
      lookup: waiting,
      approve: new MissionControlError({
        path: 'approve',
        status: 409,
        code: 'SERVICE_ACCOUNT_TAKEN',
      }),
    });

    const step = await pairing.flow().approve(review, {
      benchId: 'mac-studio',
      harnessUpdate: false,
      tasks: false,
    });

    expect(step).toMatchObject({
      step: 'review',
      error:
        'Another person already has a bench with that ID. Pick a different one.',
    });
  });
});

describe('BenchPairingFlow confirming with a passkey', () => {
  const reauth = {
    step: 'reauth',
    pairing: waiting,
    choice: { benchId: 'mac-studio', harnessUpdate: true, tasks: true },
    error: null,
  } as const;

  it('signs in with a passkey, then approves what was waiting', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });
    const auth = new FakeSignIns();

    const step = await pairing.flow({ auth }).reauthenticate(reauth);

    expect(auth.attempts).toEqual([false]);
    expect(step).toEqual({
      step: 'approved',
      benchId: 'mac-studio',
      harnessUpdate: true,
      tasks: true,
    });
  });

  it('keeps waiting, quietly, when the prompt is dismissed', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });
    const auth = new FakeSignIns();
    auth.failWith = new PasskeyAuthError({
      code: 'ERROR_CEREMONY_ABORTED',
      status: 0,
    });

    const step = await pairing.flow({ auth }).reauthenticate(reauth);

    expect(step).toEqual(reauth);
    expect(pairing.approved).toEqual([]);
  });

  it('says so when the passkey prompt failed', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });
    const auth = new FakeSignIns();
    auth.failWith = new PasskeyAuthError({
      code: 'NotAllowedError',
      status: 0,
    });

    const step = await pairing.flow({ auth }).reauthenticate(reauth);

    expect(step).toEqual({
      ...reauth,
      error: 'The passkey prompt was closed or timed out. Try again.',
    });
  });
});

describe('BenchPairingFlow denying', () => {
  it('denies the code', async () => {
    const pairing = new FakeBenchPairing({ lookup: waiting });

    const step = await pairing.flow().deny(review);

    expect(step).toEqual({ step: 'denied' });
    expect(pairing.denied).toEqual(['KXQF-7HPM']);
  });
});
