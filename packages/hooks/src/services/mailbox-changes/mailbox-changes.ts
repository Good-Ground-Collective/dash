import { type FSWatcher, watch } from 'node:fs';

/** A recursive watch on the mailbox root that says when anything under it changed. A root that doesn't exist yet is covered by the caller's poll. */
export class MailboxChanges {
  private readonly watcher: FSWatcher | undefined;
  private wake: (() => void) | undefined;

  constructor(root: string) {
    this.watcher = MailboxChanges.open(root, () => this.wake?.());
  }

  /** Resolves on the next change, on abort, or after `withinMs`, whichever comes first. */
  next(props: {
    withinMs: number;
    signal: AbortSignal | undefined;
  }): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        props.signal?.removeEventListener('abort', finish);
        this.wake = undefined;
        resolve();
      };
      const timer = setTimeout(finish, props.withinMs);

      this.wake = finish;
      props.signal?.addEventListener('abort', finish, { once: true });
    });
  }

  close(): void {
    this.watcher?.close();
  }

  private static readonly POLL_INTERVAL_MS = 1_000;

  /**
   * Calls `look` at once, then on each change under `directory` and at least every
   * `POLL_INTERVAL_MS`, since a watch can miss events, until it finds something. `undefined` once
   * `timeoutMs` has passed or `signal` is aborted.
   */
  static async lookUntil<Found>(props: {
    directory: string;
    look: () => Promise<Found | undefined>;
    timeoutMs: number;
    signal: AbortSignal | undefined;
  }): Promise<Found | undefined> {
    const deadline = Date.now() + props.timeoutMs;
    const changes = new MailboxChanges(props.directory);

    try {
      for (;;) {
        const found = await props.look();

        if (found !== undefined) {
          return found;
        }

        const remaining = deadline - Date.now();

        if (remaining <= 0 || props.signal?.aborted === true) {
          return undefined;
        }
        await changes.next({
          withinMs: Math.min(MailboxChanges.POLL_INTERVAL_MS, remaining),
          signal: props.signal,
        });
      }
    } finally {
      changes.close();
    }
  }

  private static open(
    root: string,
    onChange: () => void,
  ): FSWatcher | undefined {
    try {
      const watcher = watch(root, { recursive: true }, onChange);
      watcher.on('error', () => watcher.close());
      return watcher;
    } catch {
      return undefined;
    }
  }
}
