import { z } from 'zod';

import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import {
  BestEffortReaderLeaseRefresh,
  type ReaderLeaseRefresher,
} from '#src/services/reader-lease/reader-lease-refresh.js';

const readerLeaseRenewerPropsSchema = z.object({
  lease: z.custom<ReaderLeaseRefresher>(),
  intervalMs: z.int().positive().describe('How often the lease is renewed.'),
  holdsLock: z
    .custom<() => boolean>()
    .describe(
      'Whether the relay still holds its lock; the lease is renewed only while it does.',
    ),
});

export type ReaderLeaseRenewerProps = z.input<
  typeof readerLeaseRenewerPropsSchema
>;

/**
 * Renews a reader lease on a timer of its own while the relay runs, so a failing or slow delivery pass,
 * or a backoff sleep, can never let the lease lapse under a relay that is still alive. It renews only
 * while the lock is held. `stop` waits for a renewal in flight, so nothing is written after it returns.
 */
export class ReaderLeaseRenewer {
  private readonly lease: ReaderLeaseRefresher;
  private readonly intervalMs: number;
  private readonly holdsLock: () => boolean;
  private timer: NodeJS.Timeout | undefined;
  private renewing: Promise<void> = Promise.resolve();
  private running = false;
  private inFlight = false;
  private due = false;

  constructor(props: ReaderLeaseRenewerProps) {
    const valid = readerLeaseRenewerPropsSchema.parse(props);

    this.lease = valid.lease;
    this.intervalMs = valid.intervalMs;
    this.holdsLock = valid.holdsLock;
  }

  /** Renews now, then every `intervalMs` until `stop`; a tick that finds a renewal in flight runs one more right after it, never two at once. */
  start(): void {
    this.running = true;
    this.tick();
    this.timer = setInterval(() => {
      this.tick();
    }, this.intervalMs);
    this.timer.unref();
  }

  /** Stops renewing and waits for a renewal in flight. Stopping twice is fine. */
  async stop(): Promise<void> {
    this.running = false;
    clearInterval(this.timer);
    await this.renewing;
  }

  /** Stops renewing and deletes the lease, for a relay that halts or hands over. */
  async retire(): Promise<void> {
    await this.stop();
    await this.lease.remove();
  }

  /** Stops renewing and leaves the lease fresh for the idle period, as the relay drains and exits. */
  async park(): Promise<void> {
    await this.stop();
    await this.lease.renew(BestEffortReaderLeaseRefresh.IDLE_TTL_MS);
  }

  private tick(): void {
    this.due = true;
    if (!this.inFlight) {
      this.inFlight = true;
      this.renewing = this.renewWhileDue();
    }
  }

  private async renewWhileDue(): Promise<void> {
    try {
      while (this.due) {
        this.due = false;
        await this.renew();
      }
    } finally {
      this.inFlight = false;
    }
  }

  private async renew(): Promise<void> {
    if (this.running && this.holdsLock()) {
      await this.lease.renew();
    }
  }

  /** Starts renewing the hooks relay's lease at the cadence `relayConfig` sets, while `holdsLock` says the relay holds its lock. */
  static startForRelay(props: {
    config: HooksConfig;
    relayConfig: RelayConfig;
    log: HookLog;
    holdsLock: () => boolean;
  }): ReaderLeaseRenewer {
    const renewer = new ReaderLeaseRenewer({
      lease: BestEffortReaderLeaseRefresh.forRelay(props),
      intervalMs: props.relayConfig.leaseRenewMs,
      holdsLock: props.holdsLock,
    });
    renewer.start();
    return renewer;
  }
}
