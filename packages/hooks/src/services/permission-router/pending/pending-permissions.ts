import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { pendingPermissionRecordSchema } from '#src/services/permission-router/pending/pending-permission-record.js';

const pendingPermissionsPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type PendingPermissionsProps = z.input<
  typeof pendingPermissionsPropsSchema
>;

interface Waiting {
  questionId: string;
  fingerprint: string;
}

/**
 * The files, in the state directory, that tie a waiting permission hook to the tool call that
 * settles its prompt. `PermissionRequest` has no tool call ID, so a `PostToolUse` finds the ask by
 * its tool call's fingerprint, and acts only when exactly one live ask has it. Three kinds of file
 * sit in a session's folder: an ask the hook is waiting on, a `.ran` mark a `PostToolUse` puts
 * there to tell the hook its tool ran, and a token the hook leaves when Dash allowed the call, so
 * the call's own `PostToolUse` is not taken for a terminal Yes to an identical ask. A file a
 * killed hook leaves is removed once its process is gone or it is old.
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

    await mkdir(directory, { recursive: true, mode: 0o700 });
    await this.sweep(directory);
    const target = path.join(
      directory,
      `${props.questionId}${PendingPermissions.ASK_SUFFIX}`,
    );
    const temporary = `${target}.${process.pid}.tmp`;

    await writeFile(
      temporary,
      JSON.stringify({ fingerprint: props.fingerprint, pid: process.pid }),
      { mode: 0o600 },
    );
    await rename(temporary, target);
  }

  /** Removes the ask and its `.ran` mark, once the hook is done with them. */
  async release(props: {
    sessionId: string;
    questionId: string;
  }): Promise<void> {
    const base = path.join(this.directory(props.sessionId), props.questionId);

    await Promise.all([
      rm(`${base}${PendingPermissions.ASK_SUFFIX}`, { force: true }),
      rm(`${base}${PendingPermissions.RAN_SUFFIX}`, { force: true }),
    ]);
  }

  async hasRan(props: {
    sessionId: string;
    questionId: string;
  }): Promise<boolean> {
    return stat(
      path.join(
        this.directory(props.sessionId),
        `${props.questionId}${PendingPermissions.RAN_SUFFIX}`,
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

    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(
        directory,
        `${props.fingerprint}.${randomUUID()}${PendingPermissions.ALLOWED_SUFFIX}`,
      ),
      '',
      { mode: 0o600 },
    );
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
    const names = await readdir(directory).catch(() => []);
    if (names.length === 0) {
      return undefined;
    }

    const live = await this.sweep(directory, names);
    const token = live.tokens.find((name) =>
      name.startsWith(`${props.fingerprint}.`),
    );
    if (token !== undefined) {
      await rm(path.join(directory, token), { force: true });
      return undefined;
    }

    const [only, ...others] = live.asks.filter(
      ({ fingerprint }) => fingerprint === props.fingerprint,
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
        path.join(directory, `${questionId}${PendingPermissions.ASK_SUFFIX}`),
        path.join(directory, `${questionId}${PendingPermissions.RAN_SUFFIX}`),
      );
      return questionId;
    } catch {
      return undefined;
    }
  }

  /** Removes stale files and returns the live asks and tokens. */
  private async sweep(
    directory: string,
    known?: string[],
  ): Promise<{ asks: Waiting[]; tokens: string[] }> {
    const names = known ?? (await readdir(directory).catch(() => []));
    const asks: Waiting[] = [];
    const tokens: string[] = [];

    for (const name of names) {
      const file = path.join(directory, name);
      const isToken = name.endsWith(PendingPermissions.ALLOWED_SUFFIX);
      const isAsk = name.endsWith(PendingPermissions.ASK_SUFFIX);
      const waiting = isAsk ? await this.waiting(name, file) : undefined;
      const old = await this.isOld(
        file,
        isToken
          ? PendingPermissions.ALLOWED_MAX_AGE_MS
          : PendingPermissions.ASK_MAX_AGE_MS,
      );

      if (old || (isAsk && waiting === undefined)) {
        await rm(file, { force: true });
      } else if (isToken) {
        tokens.push(name);
      } else if (waiting !== undefined) {
        asks.push(waiting);
      }
    }

    return { asks, tokens };
  }

  private async isOld(file: string, maxAgeMs: number): Promise<boolean> {
    const modified = await stat(file).then(
      ({ mtimeMs }) => mtimeMs,
      () => undefined,
    );

    return modified !== undefined && Date.now() - modified > maxAgeMs;
  }

  private async waiting(
    name: string,
    file: string,
  ): Promise<Waiting | undefined> {
    const text = await readFile(file, 'utf8').catch(() => '');
    const record = pendingPermissionRecordSchema.safeParse(text);

    return record.success && PendingPermissions.isAlive(record.data.pid)
      ? {
          questionId: name.slice(0, -PendingPermissions.ASK_SUFFIX.length),
          fingerprint: record.data.fingerprint,
        }
      : undefined;
  }

  private directory(sessionId: string): string {
    return path.join(
      this.config.stateDirectory,
      'permission-asks',
      encodeURIComponent(sessionId),
    );
  }

  static readonly ASK_SUFFIX = '.ask';
  static readonly RAN_SUFFIX = '.ran';
  static readonly ALLOWED_SUFFIX = '.allowed';
  static readonly ASK_MAX_AGE_MS = 20 * 60_000;
  static readonly ALLOWED_MAX_AGE_MS = 60 * 60_000;

  private static isAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (cause) {
      return (
        cause instanceof Error && 'code' in cause && cause.code === 'EPERM'
      );
    }
  }
}
