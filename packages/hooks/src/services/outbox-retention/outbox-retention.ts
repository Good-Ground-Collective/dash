import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import type { HooksConfig } from '#src/config/hooks-config.js';
import { OutboxRetentionError } from '#src/errors.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';
import { RelayCursorStore } from '#src/services/relay-cursor-store/relay-cursor-store.js';

type PruneFailure = { file: string; cause: unknown };
type PruneResult = { removed: string[]; failures: PruneFailure[] };

/**
 * Deletes outbox and session files, and session mailbox folders, nobody has written to for longer than the configured retention.
 * An outbox's relay cursor goes first, so a session resumed later, whose new outbox may reuse the old
 * file's inode, is relayed from its start. Both go under the session's own lock, the one the hooks and
 * the relay write under, and only if the outbox is still unwritten-to once the lock is held.
 */
export class OutboxRetention {
  static readonly DAY_MS = 24 * 60 * 60 * 1000;

  /**
   * A counter file and what a hook killed mid-write leaves beside it: the lock, a directory of leases
   * (or an earlier version's lock file, with the claim and pending files it left mid-takeover), and a
   * counter's temporary file. Only the age cutoff decides, so a live lock, whose directory changes
   * whenever it is taken or released, is never touched.
   */
  private static readonly SESSION_FILE =
    /\.json(\.lock(\..+\.(claimed|pending))?|\.\d+\.tmp)?$/;

  /**
   * Runs on SessionStart, which fires once per session, so the cost isn't paid on every tool call.
   * An entry that can't be deleted doesn't stop the rest; failures are thrown together at the end.
   */
  static async prune(config: HooksConfig, now: Date): Promise<string[]> {
    const outbox = await OutboxRetention.pruneDirectory({
      directory: config.outboxDirectory,
      stemOf: (name) =>
        name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : undefined,
      cutoffMs:
        now.getTime() - config.outboxRetentionDays * OutboxRetention.DAY_MS,
      beforeRemove: (stem) =>
        RelayCursorStore.remove(config.relayCursorsDirectory, stem),
      lockPathFor: (stem) =>
        path.join(config.sessionsDirectory, `${stem}.json.lock`),
    });
    const sessions = await OutboxRetention.pruneDirectory({
      directory: config.sessionsDirectory,
      stemOf: (name) => {
        const match = OutboxRetention.SESSION_FILE.exec(name);
        return match === null ? undefined : name.slice(0, match.index);
      },
      cutoffMs:
        now.getTime() - config.sessionRetentionDays * OutboxRetention.DAY_MS,
    });

    const mailboxes = await OutboxRetention.pruneMailboxes({
      root: config.mailboxRoot,
      cutoffMs:
        now.getTime() - config.outboxRetentionDays * OutboxRetention.DAY_MS,
    });

    const failures = [
      ...outbox.failures,
      ...sessions.failures,
      ...mailboxes.failures,
    ];
    if (failures.length > 0) {
      throw new OutboxRetentionError({ failures });
    }

    return [...outbox.removed, ...sessions.removed, ...mailboxes.removed];
  }

  /**
   * Deletes each session folder under the mailbox root whose newest entry, the folder itself, its
   * `outbox/` and `inbox/` and every file in them, is older than the cutoff. It checks again right
   * before deleting, so a message written meanwhile keeps the folder.
   */
  private static async pruneMailboxes(props: {
    root: string;
    cutoffMs: number;
  }): Promise<PruneResult> {
    const entries = await readdir(props.root, { withFileTypes: true }).catch(
      () => [],
    );
    const result: PruneResult = { removed: [], failures: [] };

    for (const entry of entries.filter((candidate) =>
      candidate.isDirectory(),
    )) {
      const folder = path.join(props.root, entry.name);
      try {
        if ((await OutboxRetention.newestMtime(folder)) < props.cutoffMs) {
          await rm(folder, { force: true, recursive: true });
          result.removed.push(folder);
        }
      } catch (cause) {
        result.failures.push({ file: folder, cause });
      }
    }

    return result;
  }

  /** The latest modification time of a folder and everything in it. An entry that vanishes mid-walk counts as touched, so a folder racing with its writer is kept. */
  private static async newestMtime(folder: string): Promise<number> {
    try {
      let newest = (await stat(folder)).mtimeMs;
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const child = path.join(folder, entry.name);
        const modified = entry.isDirectory()
          ? await OutboxRetention.newestMtime(child)
          : (await stat(child)).mtimeMs;
        newest = Math.max(newest, modified);
      }
      return newest;
    } catch {
      return Number.POSITIVE_INFINITY;
    }
  }

  private static async pruneDirectory(props: {
    directory: string;
    stemOf: (name: string) => string | undefined;
    cutoffMs: number;
    beforeRemove?: (stem: string) => Promise<void>;
    lockPathFor?: (stem: string) => string;
  }): Promise<PruneResult> {
    const { directory, stemOf, cutoffMs, beforeRemove, lockPathFor } = props;
    const names = await readdir(directory).catch(() => []);
    const result: PruneResult = { removed: [], failures: [] };

    for (const name of names) {
      const stem = stemOf(name);
      if (stem === undefined) {
        continue;
      }
      const file = path.join(directory, name);
      const isExpired = async (): Promise<boolean> => {
        const modified = await stat(file).then(
          (stats) => stats.mtimeMs,
          () => Number.POSITIVE_INFINITY,
        );
        return modified < cutoffMs;
      };

      if (await isExpired()) {
        try {
          const remove = async (): Promise<boolean> => {
            if (!(await isExpired())) {
              return false;
            }
            await beforeRemove?.(stem);
            await rm(file, { force: true, recursive: file.endsWith('.lock') });
            return true;
          };

          const removed =
            lockPathFor === undefined
              ? await remove()
              : await new FileLock({ lockPath: lockPathFor(stem) }).hold(
                  remove,
                );
          if (removed) {
            result.removed.push(file);
          }
        } catch (cause) {
          result.failures.push({ file, cause });
        }
      }
    }

    return result;
  }
}
