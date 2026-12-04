import { vi } from 'vitest';

import { GithubReconcileWorkflows } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';

/** Records which connection each review asked the reads to refresh, without starting a read. */
export class ReconcileRequests {
  readonly owned: string[] = [];
  readonly guest: string[] = [];

  constructor() {
    vi.spyOn(
      GithubReconcileWorkflows.prototype,
      'syncConnection',
    ).mockImplementation(async ({ connectionId }) => {
      await Promise.resolve();
      this.owned.push(connectionId);
    });
    vi.spyOn(
      GithubReconcileWorkflows.prototype,
      'syncGuestConnection',
    ).mockImplementation(async ({ connectionId }) => {
      await Promise.resolve();
      this.guest.push(connectionId);
    });
  }
}
