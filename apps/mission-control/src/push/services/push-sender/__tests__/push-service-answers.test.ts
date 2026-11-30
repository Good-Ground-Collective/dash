import { describe, expect, it } from 'vitest';
import { WebPushError } from 'web-push';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import { PushServiceAnswers } from '#src/push/services/push-sender/push-service-answers.ts';

class Refused {
  static with(statusCode: number): WebPushError {
    return new WebPushError(
      'refused',
      statusCode,
      {},
      '',
      'https://fcm.googleapis.com/fcm/send/send/abc',
    );
  }
}

describe('PushServiceAnswers', () => {
  it.each([404, 410])('reads %i as the subscription being gone', (code) => {
    expect(PushServiceAnswers.ofFailure(Refused.with(code))).toBe('gone');
  });

  it.each([400, 401, 403, 413])(
    'reads %i as a refusal that a retry cannot change',
    (code) => {
      expect(PushServiceAnswers.ofFailure(Refused.with(code))).toBe('refused');
    },
  );

  it.each([408, 429, 500, 503])(
    'reads %i as a failure to try again',
    (code) => {
      const answer = PushServiceAnswers.ofFailure(Refused.with(code));

      expect(answer).toBeInstanceOf(PushDeliveryFailedError);
      expect(answer).toMatchObject({ pushStatusCode: code });
    },
  );

  it('reads no answer at all as a failure', () => {
    const cause = new Error('ECONNRESET');

    const answer = PushServiceAnswers.ofFailure(cause);

    expect(answer).toBeInstanceOf(PushDeliveryFailedError);
    expect(answer).toMatchObject({ pushStatusCode: null, cause });
  });
});
