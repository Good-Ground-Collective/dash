import { randomUUID } from 'node:crypto';
import { readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { PendingFileNames } from '#src/services/permission-router/pending/pending-file-names.js';
import { PendingFolder } from '#src/services/permission-router/pending/pending-folder.js';
import { PermissionAskSweep } from '#src/services/permission-router/pending/permission-ask-sweep.js';

const pendingPermissionsPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type PendingPermissionsProps = z.input<
  typeof pendingPermissionsPropsSchema
>;

/**
 * The files, in the state directory, that tie a waiting permission hook to the tool call that
 * settles its prompt. `PermissionRequest` has no tool call ID, so a `PostToolUse` finds the ask by
 * its tool call's fingerprint, and acts only when exactly one live ask has it. Three kinds of file
 * sit in a session's folder: an ask the hook is waiting on, a `.ran` mark a `PostToolUse` puts
 * there to tell the hook its tool ran, and a token the hook leaves when Dash allowed the call, so
 * the call's own `PostToolUse` is not taken for a terminal Yes to an identical ask. A file a
 * killed hook leaves is removed once its process is gone or it is old. A session's folder is
 * removed when its last file goes, and `register` clears stale files and empty folders out of
 * other sessions' folders too, so nothing is left for sessions that never run again.
 */
export class PendingPermissions {
  private readonly config: HooksConfig;

  constructor(props: PendingPermissionsProps) {
    const valid = pendingPermissionsPropsSchema.parse(props);

    this.config = valid.config;
  }

  async register(props: {
    sessionId: string;
    questionId: string;
    fingerprint: string;
  }): Promise<void> {
    const directory = this.directory(props.sessionId);
    const target = path.join(
      directory,
      `${props.questionId}${PendingFileNames.ASK_SUFFIX}`,
    );
    const temporary = `${target}.${process.pid}.tmp`;

    await PendingFolder.write({
      directory,
      file: temporary,
      content: JSON.stringify({
        fingerprint: props.fingerprint,
        pid: process.pid,
      }),
    });
    await PermissionAskSweep.sweep(directory);
    await PermissionAskSweep.sweepOtherSessions({
      root: this.root(),
      keep: path.basename(directory),
    });
    await rename(temporary, target);
  }

  /** Removes the ask and its `.ran` mark, once the hook is done with them. */
  async release(props: {
    sessionId: string;
    questionId: string;
  }): Promise<void> {
    const base = path.join(this.directory(props.sessionId), props.questionId);

    await Promise.all([
      rm(`${base}${PendingFileNames.ASK_SUFFIX}`, { force: true }),
      rm(`${base}${PendingFileNames.RAN_SUFFIX}`, { force: true }),
    ]);
    await PermissionAskSweep.removeIfEmpty(this.directory(props.sessionId));
  }

  async hasRan(props: {
    sessionId: string;
    questionId: string;
  }): Promise<boolean> {
    return stat(
      path.join(
        this.directory(props.sessionId),
        `${props.questionId}${PendingFileNames.RAN_SUFFIX}`,
      ),
    ).then(
      () => true,
      () => false,
    );
  }

  /** Calls `onRan` once, at the first poll that finds the `.ran` mark. Stop it with `clearInterval`. */
  watchRan(props: {
    sessionId: string;
    questionId: string;
    intervalMs: number;
    onRan: () => void;
  }): NodeJS.Timeout {
    let reported = false;

    return setInterval(() => {
      void this.hasRan(props).then((ran) => {
        if (ran && !reported) {
          reported = true;
          props.onRan();
        }
      });
    }, props.intervalMs);
  }

  /** Records that Dash allowed a tool call with this fingerprint, so the call's own `PostToolUse` closes nothing. */
  async allowedFromDash(props: {
    sessionId: string;
    fingerprint: string;
  }): Promise<void> {
    const directory = this.directory(props.sessionId);

    await PendingFolder.write({
      directory,
      file: path.join(
        directory,
        `${props.fingerprint}.${randomUUID()}${PendingFileNames.ALLOWED_SUFFIX}`,
      ),
      content: '',
    });
  }

  /**
   * Whether the session has an ask whose hook is alive and waiting. Only reads: it removes
   * nothing, and a `.ran` mark or a token does not count. When the folder can't be read it
   * says no.
   */
  async hasLiveAsk(sessionId: string): Promise<boolean> {
    const { asks } = await PermissionAskSweep.scan(this.directory(sessionId));

    return asks.length > 0;
  }

  /**
   * For a tool call that ran: the ID of the one ask it settled, now marked `.ran`, or `undefined`
   * when it settled none. A call Dash allowed uses up its token and settles nothing. Two live asks
   * with the call's fingerprint cannot be told apart, so neither is taken.
   */
  async claim(props: {
    sessionId: string;
    fingerprint: string;
  }): Promise<string | undefined> {
    const directory = this.directory(props.sessionId);
    const claimed = await this.claimIn(directory, props.fingerprint);

    await PermissionAskSweep.removeIfEmpty(directory);

    return claimed;
  }

  private async claimIn(
    directory: string,
    fingerprint: string,
  ): Promise<string | undefined> {
    const names = await readdir(directory).catch(() => []);
    if (names.length === 0) {
      return undefined;
    }

    const live = await PermissionAskSweep.sweep(directory, names);
    const token = live.tokens.find((name) =>
      name.startsWith(`${fingerprint}.`),
    );
    if (token !== undefined) {
      await rm(path.join(directory, token), { force: true });
      return undefined;
    }

    const [only, ...others] = live.asks.filter(
      (ask) => ask.fingerprint === fingerprint,
    );
    if (only === undefined || others.length > 0) {
      return undefined;
    }

    return this.mark(directory, only.questionId);
  }

  private async mark(
    directory: string,
    questionId: string,
  ): Promise<string | undefined> {
    try {
      await rename(
        path.join(directory, `${questionId}${PendingFileNames.ASK_SUFFIX}`),
        path.join(directory, `${questionId}${PendingFileNames.RAN_SUFFIX}`),
      );
      return questionId;
    } catch {
      return undefined;
    }
  }

  private directory(sessionId: string): string {
    return path.join(this.root(), encodeURIComponent(sessionId));
  }

  private root(): string {
    return path.join(this.config.stateDirectory, 'permission-asks');
  }
}
