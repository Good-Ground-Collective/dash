import type { PullRequestDetails } from '@dash/integrations-core';

export const pullDetailsLifetimeMs = 60 * 1000;
export const maxCachedPulls = 200;

interface CachedPull {
  id: string;
  details: PullRequestDetails;
  expiresAt: number;
}

/** Pull request details held for one minute per credential and node id, so reopening a pull request does not read GitHub again. Closing issues depend on what the credential can see, so one credential's details are never handed to another. The oldest go first once more than 200 are held. */
export class PullDetailsCache {
  private readonly pulls = new Map<string, CachedPull>();
  private readonly forgotten = new Map<string, number>();
  private generation = 0;
  private prunedThrough = 0;

  /** Taken before a read starts and handed to `set`, so a read that began before `forget` cannot cache what it found. */
  startRead(): number {
    return this.generation;
  }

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
    startedAt: number;
  }): void {
    if (
      (this.forgotten.get(props.id) ?? this.prunedThrough) > props.startedAt
    ) {
      return;
    }
    const key = PullDetailsCache.keyFor(props);
    this.pulls.delete(key);
    this.pulls.set(key, {
      id: props.id,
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

  /** Drops what is held for the pull request under every credential, so the next read asks GitHub, and keeps a read already in flight from caching what it found. */
  forget(props: { id: string }): void {
    this.generation += 1;
    this.forgotten.delete(props.id);
    this.forgotten.set(props.id, this.generation);
    for (const [heldId, forgottenAt] of this.forgotten) {
      if (this.forgotten.size <= maxCachedPulls) {
        break;
      }
      this.prunedThrough = Math.max(this.prunedThrough, forgottenAt);
      this.forgotten.delete(heldId);
    }
    for (const [key, cached] of this.pulls) {
      if (cached.id === props.id) {
        this.pulls.delete(key);
      }
    }
  }

  private static keyFor(props: { credential: string; id: string }): string {
    return JSON.stringify([props.credential, props.id]);
  }
}
