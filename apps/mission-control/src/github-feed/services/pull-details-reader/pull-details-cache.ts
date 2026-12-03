import type { PullRequestDetails } from '@dash/integrations-core';

export const pullDetailsLifetimeMs = 60 * 1000;
const maxCachedPulls = 200;

interface CachedPull {
  details: PullRequestDetails;
  expiresAt: number;
}

/** Pull request details held by node id for one minute, so reopening a pull request does not read GitHub again. The oldest go first once more than 200 are held. */
export class PullDetailsCache {
  private readonly pulls = new Map<string, CachedPull>();

  get(id: string): PullRequestDetails | null {
    const cached = this.pulls.get(id);
    if (cached === undefined) {
      return null;
    }
    if (cached.expiresAt <= Date.now()) {
      this.pulls.delete(id);
      return null;
    }
    return cached.details;
  }

  set(props: { id: string; details: PullRequestDetails }): void {
    this.pulls.delete(props.id);
    this.pulls.set(props.id, {
      details: props.details,
      expiresAt: Date.now() + pullDetailsLifetimeMs,
    });

    for (const heldId of this.pulls.keys()) {
      if (this.pulls.size <= maxCachedPulls) {
        break;
      }
      this.pulls.delete(heldId);
    }
  }
}
