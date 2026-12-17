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
