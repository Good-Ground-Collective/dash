import { z } from 'zod';

import type {
  DispatchedDelivery,
  WebhookEventHandler,
} from '#src/connections/contracts/webhook-events.ts';
import type { InstallationPermissionsCache } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';

const acceptedPermissionsHandlerPropsSchema = z.object({
  permissions: z.custom<InstallationPermissionsCache>(),
});

/**
 * Forgets an installation's permissions once its owner accepts new ones, so what the person may
 * do there follows the new levels straight away.
 */
export class AcceptedPermissionsHandler implements WebhookEventHandler {
  readonly provider = 'github';
  readonly event = 'installation';
  readonly actions: readonly string[] = ['new_permissions_accepted'];
  private readonly permissions: InstallationPermissionsCache;

  constructor(props: z.input<typeof acceptedPermissionsHandlerPropsSchema>) {
    this.permissions =
      acceptedPermissionsHandlerPropsSchema.parse(props).permissions;
  }

  async handle(delivery: DispatchedDelivery): Promise<void> {
    const { installationId } = delivery;
    if (installationId !== null) {
      this.permissions.forgetPermissions({ installationId });
    }
  }
}
