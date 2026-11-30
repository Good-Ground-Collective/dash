import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  PushPermissionDeniedError,
  PushUnsupportedError,
} from '#lib/push/push-errors.ts';
import { PushWording } from '#lib/push/push-wording.ts';

class Refusals {
  static status(status: number): MissionControlError {
    return new MissionControlError({ path: '/api/push', status });
  }
}

describe('PushWording.explain', () => {
  it('tells a person who declined where to allow notifications', () => {
    expect(PushWording.explain(new PushPermissionDeniedError())).toContain(
      'needs your permission',
    );
  });

  it('says the browser cannot receive push when it has no service worker', () => {
    expect(PushWording.explain(new PushUnsupportedError())).toContain(
      'can’t receive push notifications',
    );
  });

  it('says notifications are not set up when Mission Control answers 409', () => {
    expect(PushWording.explain(Refusals.status(409))).toContain(
      'aren’t set up',
    );
  });

  it('asks the person to sign in again when Mission Control answers 401', () => {
    expect(PushWording.explain(Refusals.status(401))).toContain(
      'Sign in again',
    );
  });

  it('falls back to a generic message for anything else', () => {
    const generic = 'Dash couldn’t change notifications for this browser.';

    expect(PushWording.explain(Refusals.status(500))).toContain(generic);
    expect(PushWording.explain(new Error('boom'))).toContain(generic);
    expect(PushWording.explain('boom')).toContain(generic);
  });
});

describe('PushWording.unavailable', () => {
  it.each(['needs-home-screen', 'unsupported', 'blocked'] as const)(
    'explains %s',
    (status) => {
      expect(PushWording.unavailable(status)).not.toBeNull();
    },
  );

  it.each(['on', 'off'] as const)('has nothing to say when %s', (status) => {
    expect(PushWording.unavailable(status)).toBeNull();
  });
});
