import { describe, expect, it } from 'vitest';

import { PushEndpoints } from '#src/push/definitions/push-endpoints/push-endpoints.ts';

describe('PushEndpoints', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://db5p.notify.windows.com/?token=abc',
    'https://web.push.apple.com/abc',
    'https://api.push.apple.com/3/device/abc',
  ])('accepts the push service address %s', (endpoint) => {
    expect(PushEndpoints.isAllowed(endpoint)).toBe(true);
  });

  it.each([
    ['a host that only contains an address', 'https://127.0.0.1.nip.io/x'],
    ['an unrelated host', 'https://attacker.example.com/x'],
    ['an IPv4 literal', 'https://127.0.0.1/x'],
    ['an IPv6 literal', 'https://[::1]/x'],
    ['a plain-http address', 'http://fcm.googleapis.com/x'],
    ['not an address', 'fcm.googleapis.com'],
    ['a prefix of an allowed host', 'https://evilfcm.googleapis.com/x'],
    [
      'an allowed host as the start of another',
      'https://evilfcm.googleapis.com.attacker.example/x',
    ],
    [
      'a suffix without its dot boundary',
      'https://evilpush.services.mozilla.com/x',
    ],
    ['the bare suffix', 'https://notify.windows.com/x'],
    [
      'an allowed host in the credentials',
      'https://fcm.googleapis.com@attacker.example.com/x',
    ],
  ])('refuses %s', (_name, endpoint) => {
    expect(PushEndpoints.isAllowed(endpoint)).toBe(false);
  });
});
