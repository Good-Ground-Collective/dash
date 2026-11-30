import { z } from 'zod';

import {
  MetricsUpstreamRejectedError,
  UnreadableMetricsExportError,
} from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MetricsExportBuffer } from '#src/services/metrics-export-buffer/metrics-export-buffer.js';
import type { MetricsUpstream } from '#src/services/metrics-upstream/metrics-upstream.js';

const bufferedDashExportDeliveryPropsSchema = z.object({
  buffer: z.custom<MetricsExportBuffer>(),
  dash: z.custom<MetricsUpstream>(),
  log: z.custom<HookLog>(),
  pollMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often a caught-up delivery looks for newly buffered exports.',
    ),
  minBackoffMs: z.int().positive().default(1_000),
  maxBackoffMs: z
    .int()
    .positive()
    .default(5 * 60_000)
    .describe(
      'The longest wait between attempts while Dash is unreachable. Delivery keeps trying for as long as it is.',
    ),
});

export type BufferedDashExportDeliveryProps = z.input<
  typeof bufferedDashExportDeliveryPropsSchema
>;

/** Carries buffered exports to Dash in the order they arrived. */
export interface DashExportDelivery {
  start(): void;
  /** Cuts a caught-up delivery's wait short because a new export was buffered. */
  wake(): void;
  stop(): Promise<void>;
}

/**
 * Sends each buffered export to Dash and removes it once Dash accepts it. While Dash is
 * unreachable, or refuses the key, it backs off exponentially, with jitter, up to `maxBackoffMs`,
 * and never drops an export; one Dash says it will never accept is dropped so it can't hold up the
 * rest. Only the first failure of a run of failures is logged.
 */
export class BufferedDashExportDelivery implements DashExportDelivery {
  private readonly buffer: MetricsExportBuffer;
  private readonly dash: MetricsUpstream;
  private readonly log: HookLog;
  private readonly pollMs: number;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;
  private stopping = false;
  private sleeping: { end: () => void; wakeable: boolean } | undefined;
  private running: Promise<void> | undefined;

  constructor(props: BufferedDashExportDeliveryProps) {
    const valid = bufferedDashExportDeliveryPropsSchema.parse(props);

    this.buffer = valid.buffer;
    this.dash = valid.dash;
    this.log = valid.log;
    this.pollMs = valid.pollMs;
    this.minBackoffMs = valid.minBackoffMs;
    this.maxBackoffMs = valid.maxBackoffMs;
  }

  start(): void {
    this.running ??= this.deliverUntilStopped();
  }

  wake(): void {
    if (this.sleeping?.wakeable) {
      this.sleeping.end();
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.sleeping?.end();
    await this.running;
  }

  private async deliverUntilStopped(): Promise<void> {
    let failures = 0;

    while (!this.stopping) {
      try {
        const delivered = await this.deliverNext();
        failures = 0;
        if (!delivered) {
          await this.sleep(this.pollMs, { wakeable: true });
        }
      } catch (cause) {
        if (failures === 0) {
          this.log.failure({ event: 'tee', cause, now: new Date() });
        }
        failures += 1;
        await this.sleep(this.backoffMs(failures), { wakeable: false });
      }
    }
  }

  /** `false` when nothing is waiting. Throws when Dash couldn't take the export, which stays buffered. */
  private async deliverNext(): Promise<boolean> {
    let next;
    try {
      next = await this.buffer.oldest();
    } catch (cause) {
      if (cause instanceof UnreadableMetricsExportError) {
        this.log.failure({ event: 'tee', cause, now: new Date() });
        return true;
      }
      throw cause;
    }
    if (next === undefined) {
      return false;
    }

    try {
      await this.dash.send(next.export);
    } catch (cause) {
      if (!(cause instanceof MetricsUpstreamRejectedError)) {
        throw cause;
      }
      this.log.failure({ event: 'tee', cause, now: new Date() });
    }
    await this.buffer.remove(next.id);
    return true;
  }

  /** Doubles from `minBackoffMs` with each failure in a row, capped, and spread by up to half so tees don't retry in step. */
  private backoffMs(failures: number): number {
    const ceiling = Math.min(
      this.maxBackoffMs,
      this.minBackoffMs * 2 ** Math.min(failures - 1, 30),
    );
    return Math.round(ceiling * (0.5 + Math.random() / 2));
  }

  private sleep(ms: number, options: { wakeable: boolean }): Promise<void> {
    if (this.stopping) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.sleeping = undefined;
        resolve();
      }, ms);
      this.sleeping = {
        wakeable: options.wakeable,
        end: () => {
          clearTimeout(timer);
          this.sleeping = undefined;
          resolve();
        },
      };
    });
  }
}
