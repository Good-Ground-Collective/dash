import { z } from 'zod';

import {
  FixedWindowPersonThrottle,
  type PersonThrottle,
} from '#src/connections/services/person-throttle/person-throttle.ts';
import { ObjectiveSyncCooldownError } from '#src/objectives/errors.ts';

export interface ObjectiveSyncCooldown {
  /**
   * Counts one Sync now of the connection, throwing `ObjectiveSyncCooldownError` while it cools
   * down.
   */
  attempt(props: { connectionId: string }): void;
}

const windowObjectiveSyncCooldownPropsSchema = z.object({
  windowSeconds: z.number().int().positive().default(60),
});

/** One Sync now per connection each window, held in memory, so a restart resets it. */
export class WindowObjectiveSyncCooldown implements ObjectiveSyncCooldown {
  private readonly window: PersonThrottle;

  constructor(
    props: z.input<typeof windowObjectiveSyncCooldownPropsSchema> = {},
  ) {
    this.window = new FixedWindowPersonThrottle({
      windowSeconds:
        windowObjectiveSyncCooldownPropsSchema.parse(props).windowSeconds,
      perPerson: 1,
      rejection: (rejection) => new ObjectiveSyncCooldownError(rejection),
    });
  }

  attempt(props: { connectionId: string }): void {
    this.window.attempt({ userId: props.connectionId });
  }
}
