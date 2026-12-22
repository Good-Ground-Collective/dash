import { ApnsError, Notification } from 'apns2';
import { describe, expect, it } from 'vitest';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import { ApnsAnswers } from '#src/push/services/push-sender/apns-answers.ts';

class Refused {
  static with(statusCode: number, reason: string): ApnsError {
    return new ApnsError({
      statusCode,
      notification: new Notification('a'.repeat(64)),
      response: { reason, timestamp: Date.now() },
    });
  }
}

describe('ApnsAnswers', () => {
  it.each([
    [410, 'Unregistered'],
    [410, 'ExpiredToken'],
    [400, 'BadDeviceToken'],
    [400, 'DeviceTokenNotForTopic'],
    [400, 'Unregistered'],
  ])('reads %i %s as the device being gone', (code, reason) => {
    expect(ApnsAnswers.ofFailure(Refused.with(code, reason))).toBe('gone');
  });

  it.each([
    [400, 'BadTopic'],
    [400, 'PayloadEmpty'],
    [403, 'InvalidProviderToken'],
    [403, 'BadCertificate'],
    [405, 'MethodNotAllowed'],
    [413, 'PayloadTooLarge'],
  ])('reads %i %s as a refusal that a retry cannot change', (code, reason) => {
    expect(ApnsAnswers.ofFailure(Refused.with(code, reason))).toBe('refused');
  });

  it.each([
    [403, 'ExpiredProviderToken'],
    [429, 'TooManyRequests'],
    [500, 'InternalServerError'],
    [503, 'ServiceUnavailable'],
  ])('reads %i %s as a failure to try again', (code, reason) => {
    const cause = Refused.with(code, reason);

    const answer = ApnsAnswers.ofFailure(cause);

    expect(answer).toBeInstanceOf(PushDeliveryFailedError);
    expect(answer).toMatchObject({ pushStatusCode: code, cause });
  });

  it('reads no answer at all as a failure', () => {
    const cause = new Error('ECONNRESET');

    const answer = ApnsAnswers.ofFailure(cause);

    expect(answer).toBeInstanceOf(PushDeliveryFailedError);
    expect(answer).toMatchObject({ pushStatusCode: null, cause });
  });
});
