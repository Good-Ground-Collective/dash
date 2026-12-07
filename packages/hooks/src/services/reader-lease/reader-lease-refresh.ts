import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  type ReaderLease,
  SessionMailbox,
} from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';

const readerLeaseRefreshPropsSchema = z.object({
  root: z.string().startsWith('/').describe('The mailbox root.'),
  reader: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .describe('The name the lease file is kept under, such as `hooks-relay`.'),
  log: z.custom<HookLog>(),
  intervalMs: z
    .int()
    .positive()
    .default(10_000)
    .describe('How often `refreshIfDue` rewrites the lease.'),
  ttlMs: z
    .int()
    .positive()
    .default(60_000)
    .describe('How far ahead `expiresAt` is set when no other TTL is given.'),
});

export type ReaderLeaseRefreshProps = z.input<
  typeof readerLeaseRefreshPropsSchema
>;

/** Tells writers that something reads the session mailboxes, by keeping a lease file in the mailbox root fresh. */
export interface ReaderLeaseRefresher {
  /** Renews the lease when `intervalMs` has passed since the last attempt, whether or not that attempt worked. */
  refreshIfDue(): Promise<void>;
  /** Renews the lease now, expiring `ttlMs` from now, or after the configured TTL when omitted. */
  renew(ttlMs?: number): Promise<void>;
  /** Deletes the lease, for a reader that stops on purpose. */
  remove(): Promise<void>;
}

/**
 * A `ReaderLeaseRefresher` on the local disk. The lease is built under a dot-name and renamed into
 * place, so a writer never reads a partial file. Keeping a lease is best-effort: a failure is logged,
 * once per run of consecutive failures, and swallowed, so it never blocks the relay's idle exit or a hook.
 */
export class BestEffortReaderLeaseRefresh implements ReaderLeaseRefresher {
  private readonly root: string;
  private readonly reader: string;
  private readonly log: HookLog;
  private readonly intervalMs: number;
  private readonly ttlMs: number;
  private dueAt = 0;
  private failing = false;

  constructor(props: ReaderLeaseRefreshProps) {
    const valid = readerLeaseRefreshPropsSchema.parse(props);

    this.root = valid.root;
    this.reader = valid.reader;
    this.log = valid.log;
    this.intervalMs = valid.intervalMs;
    this.ttlMs = valid.ttlMs;
  }

  async refreshIfDue(): Promise<void> {
    if (Date.now() < this.dueAt) {
      return;
    }
    this.dueAt = Date.now() + this.intervalMs;
    await this.renew();
  }

  async renew(ttlMs: number = this.ttlMs): Promise<void> {
    const now = new Date();
    const lease: ReaderLease = {
      reader: this.reader,
      pid: process.pid,
      renewedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    };

    await this.keepGoing(() => this.write(lease));
  }

  async remove(): Promise<void> {
    this.dueAt = 0;
    await this.keepGoing(() =>
      rm(SessionMailbox.readerFile(this.root, this.reader), { force: true }),
    );
  }

  private async write(lease: ReaderLease): Promise<void> {
    const target = SessionMailbox.readerFile(this.root, this.reader);
    const temporary = path.join(
      path.dirname(target),
      `.${path.basename(target)}.${process.pid}.tmp`,
    );

    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, JSON.stringify(lease), { mode: 0o600 });
      await rename(temporary, target);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }

  private async keepGoing(work: () => Promise<void>): Promise<void> {
    try {
      await work();
      this.failing = false;
    } catch (cause) {
      if (!this.failing) {
        this.log.failure({ event: 'reader-lease', cause, now: new Date() });
      }
      this.failing = true;
    }
  }

  /** How long the relay's lease stays fresh after a hook event or the relay's last pass, covering the time it is idle. */
  static readonly IDLE_TTL_MS = 10 * 60_000;

  /** The hooks relay's lease, kept at the cadence `relayConfig` sets. */
  static forRelay(props: {
    config: HooksConfig;
    relayConfig: RelayConfig;
    log: HookLog;
  }): BestEffortReaderLeaseRefresh {
    return new BestEffortReaderLeaseRefresh({
      root: props.config.mailboxRoot,
      reader: 'hooks-relay',
      log: props.log,
      intervalMs: props.relayConfig.leaseRenewMs,
      ttlMs: props.relayConfig.leaseTtlMs,
    });
  }
}
