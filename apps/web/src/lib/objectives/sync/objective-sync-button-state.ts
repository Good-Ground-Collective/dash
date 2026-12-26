import { z } from 'zod';
import { ObjectiveSyncStatus } from '#lib/objectives/sync/objective-sync-status.ts';
import { ObjectiveSyncWording } from '#lib/objectives/sync/objective-sync-wording.ts';
import type { ObjectiveSyncFinished } from '#lib/objectives/objectives-live-events.ts';

/** How long the button waits for a read's finish event before it gives up on hearing one. */
export const objectiveSyncWaitMilliseconds = 2 * 60 * 1000;

/** Mission Control's cooldown between two Sync nows of one connection. */
export const objectiveSyncCooldownMilliseconds = 60 * 1000;

/** The `?/syncNow` action's answer: no message when the read was accepted. */
export const objectiveSyncAnswerSchema = z.object({
  message: z.string().nullable(),
  retryAfterSeconds: z.number().nullable(),
});

export type ObjectiveSyncAnswer = z.infer<typeof objectiveSyncAnswerSchema>;

export interface ObjectiveSyncView {
  /** “Synced 6 minutes ago” or “Not synced yet”. */
  synced: string;
  button: string;
  disabled: boolean;
  /** Why a read didn't happen or failed. `held` is a wait, `failed` a fault. */
  notice: { text: string; tone: 'held' | 'failed' } | null;
}

export const objectiveSyncButtonStatePropsSchema = z.object({
  waitingSince: z.date().nullable().default(null),
  outcome: z.custom<ObjectiveSyncFinished>().nullable().default(null),
  refusal: z.string().nullable().default(null),
  cooldownUntil: z.date().nullable().default(null),
  turnedAway: z
    .boolean()
    .default(false)
    .describe('Whether the cooldown is one Mission Control refused with'),
});

export type ObjectiveSyncButtonStateProps = z.input<
  typeof objectiveSyncButtonStatePropsSchema
>;

/** Where the header's Sync now stands: idle, syncing, showing how a read ended, or cooling down. */
export class ObjectiveSyncButtonState {
  private readonly props: z.output<typeof objectiveSyncButtonStatePropsSchema>;

  constructor(props: ObjectiveSyncButtonStateProps = {}) {
    this.props = objectiveSyncButtonStatePropsSchema.parse(props);
  }

  /** When to stop waiting for the finish event, or `null` when no read is awaited. */
  get waitingUntil(): Date | null {
    const { waitingSince } = this.props;
    return waitingSince === null
      ? null
      : new Date(waitingSince.getTime() + objectiveSyncWaitMilliseconds);
  }

  pressed(now: Date): ObjectiveSyncButtonState {
    return new ObjectiveSyncButtonState({ waitingSince: now });
  }

  /** Takes the action's answer. An accepted read starts the cooldown and keeps waiting. */
  answered(answer: ObjectiveSyncAnswer, now: Date): ObjectiveSyncButtonState {
    const { message, retryAfterSeconds } = answer;
    if (retryAfterSeconds !== null) {
      return new ObjectiveSyncButtonState({
        cooldownUntil: new Date(now.getTime() + retryAfterSeconds * 1000),
        turnedAway: true,
      });
    }
    if (message !== null) {
      return new ObjectiveSyncButtonState({ refusal: message });
    }
    return this.with({
      cooldownUntil: new Date(
        now.getTime() + objectiveSyncCooldownMilliseconds,
      ),
    });
  }

  /**
   * A read of the connection ended. One the button was waiting for is its outcome; any later one
   * replaces an outcome already shown, which the page's refreshed data now covers.
   */
  finished(event: ObjectiveSyncFinished): ObjectiveSyncButtonState {
    const awaited = this.props.waitingSince !== null;
    return this.with({
      waitingSince: null,
      outcome: awaited ? event : null,
      refusal: null,
    });
  }

  timedOut(): ObjectiveSyncButtonState {
    return this.with({ waitingSince: null });
  }

  view(props: {
    now: Date;
    lastSyncedAt: Date | null;
    lastError: string | null;
  }): ObjectiveSyncView {
    const { now, lastSyncedAt } = props;
    const waiting = this.props.waitingSince !== null;
    const coolingSeconds = this.coolingSeconds(now);
    return {
      synced: ObjectiveSyncStatus.synced({
        lastSyncedAt: this.latestRead(lastSyncedAt),
        now,
      }),
      button: waiting ? ObjectiveSyncWording.BUSY : ObjectiveSyncWording.BUTTON,
      disabled: waiting || coolingSeconds > 0,
      notice: this.notice({ coolingSeconds, lastError: props.lastError }),
    };
  }

  /** The finish event says the tracker was read before the page's data does. */
  private latestRead(lastSyncedAt: Date | null): Date | null {
    const { outcome } = this.props;
    if (outcome?.status !== 'synced' && outcome?.status !== 'stale') {
      return lastSyncedAt;
    }
    return lastSyncedAt !== null && lastSyncedAt > outcome.finishedAt
      ? lastSyncedAt
      : outcome.finishedAt;
  }

  private coolingSeconds(now: Date): number {
    const { cooldownUntil } = this.props;
    if (cooldownUntil === null) return 0;
    return Math.max(
      0,
      Math.ceil((cooldownUntil.getTime() - now.getTime()) / 1000),
    );
  }

  private notice(props: {
    coolingSeconds: number;
    lastError: string | null;
  }): ObjectiveSyncView['notice'] {
    const { refusal, outcome, turnedAway } = this.props;
    if (refusal !== null) return { text: refusal, tone: 'failed' };
    if (turnedAway && props.coolingSeconds > 0) {
      const text = ObjectiveSyncWording.tryAgain(props.coolingSeconds);
      return { text, tone: 'held' };
    }
    const text = outcome === null ? props.lastError : outcome.message;
    if (text === null) return null;
    return { text, tone: outcome?.status === 'skipped' ? 'held' : 'failed' };
  }

  private with(
    changes: ObjectiveSyncButtonStateProps,
  ): ObjectiveSyncButtonState {
    return new ObjectiveSyncButtonState({ ...this.props, ...changes });
  }
}
