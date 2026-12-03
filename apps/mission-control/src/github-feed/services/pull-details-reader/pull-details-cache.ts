import type { PullRequestDetails } from '@dash/integrations-core';

export const pullDetailsLifetimeMs = 60 * 1000;
export const maxCachedPulls = 200;

/** Changes whenever `PullRequestDetails` gains or loses a field, so a held answer in the old shape is never served. */
export const pullDetailsCacheVersion = 2;

interface CachedPull {
  details: PullRequestDetails;
  expiresAt: number;
}

/** Pull request details held for one minute per credential and node id, so reopening a pull request does not read GitHub again. Closing issues depend on what the credential can see, so one credential's details are never handed to another. The oldest go first once more than 200 are held. */
export class PullDetailsCache {
  private readonly pulls = new Map<string, CachedPull>();

  get(props: { credential: string; id: string }): PullRequestDetails | null {
    const key = PullDetailsCache.keyFor(props);
    const cached = this.pulls.get(key);
    if (cached === undefined) {
      return null;
    }
    if (cached.expiresAt <= Date.now()) {
      this.pulls.delete(key);
      return null;
    }
    return cached.details;
  }

  set(props: {
    credential: string;
    id: string;
    details: PullRequestDetails;
  }): void {
    const key = PullDetailsCache.keyFor(props);
    this.pulls.delete(key);
    this.pulls.set(key, {
      details: props.details,
      expiresAt: Date.now() + pullDetailsLifetimeMs,
    });

    for (const heldKey of this.pulls.keys()) {
      if (this.pulls.size <= maxCachedPulls) {
        break;
      }
      this.pulls.delete(heldKey);
    }
  }

  private static keyFor(props: { credential: string; id: string }): string {
    return JSON.stringify([
      pullDetailsCacheVersion,
      props.credential,
      props.id,
    ]);
  }
}
