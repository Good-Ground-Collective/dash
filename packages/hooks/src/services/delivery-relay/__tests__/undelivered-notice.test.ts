import { describe, expect, it } from 'vitest';

import { UndeliveredNotice } from '#src/services/delivery-relay/undelivered-notice.js';

const subject = 'Artifact 0198f3c2 version 2';

describe('UndeliveredNotice', () => {
  it.each([
    [
      'unconfigured',
      'no bench daemon is installed and the Dash relay has no configuration',
      'Dash is set up here',
    ],
    [
      'halted',
      "Dash refused this machine's key and the relay has stopped",
      'the key is replaced',
    ],
    [
      'invalid-configuration',
      "no bench daemon is installed and the Dash relay's configuration is invalid (the details are in hooks.log)",
      'the configuration is fixed',
    ],
    [
      'relay-not-started',
      'the Dash relay that delivers it could not be started (the details are in hooks.log)',
      'a relay runs',
    ],
  ] as const)(
    'says why %s and what it waits for',
    (undelivered, why, until) => {
      expect(UndeliveredNotice.text({ subject, undelivered })).toBe(
        `${subject} is saved on this machine, but nothing here will deliver it to Dash: ${why}. The owner will not see it until ${until}.`,
      );
    },
  );
});
