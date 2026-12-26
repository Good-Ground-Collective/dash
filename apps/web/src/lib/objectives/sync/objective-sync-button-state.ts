import { z } from 'zod';
import type { ObjectiveSyncAnswer } from '#lib/objectives/sync/objective-sync-answer.ts';
import { ObjectiveSyncStatus } from '#lib/objectives/sync/objective-sync-status.ts';
import { ObjectiveSyncWording } from '#lib/objectives/sync/objective-sync-wording.ts';
import type { ObjectiveSyncFinished } from '#lib/objectives/objectives-live-events.ts';

/** How long the button waits for a read's finish event before it gives up on hearing one. */
export const objectiveSyncWaitMilliseconds = 2 * 60 * 1000;

/**
 * Mission Control's cooldown between two Sync nows of one connection. It mirrors the
 * `windowSeconds` default of `WindowObjectiveSyncCooldown` in
 * `apps/mission-control/src/objectives/services/objective-sync-now/objective-sync-cooldown.ts`.
 */
export const objectiveSyncCooldownMilliseconds = 60 * 1000;

export interface ObjectiveSyncView {
  /** “Synced 6 minutes ago” or “Not synced yet”. */
  synced: string;
  button: string;
  disabled: boolean;
  /** Why a read didn't happen or failed. */
  notice: ObjectiveSyncNotice | null;
}

export interface ObjectiveSyncNotice {
  text: string;
  /** `held` is a wait, `failed` a fault. */
  tone: 'held' | 'failed';
  /** How this press ended, a cooldown counting down, or the error the connection already had. */
  source: 'press' | 'cooldown' | 'stored';
}

export const objectiveSyncButtonStatePropsSchema = z.object({
  waitingSince: z.date().nullable().default(null),
  pressedAt: z
    .date()
    .nullable()
    .default(null)
    .describe(
      'When Sync now was last pressed, which an accepted read’s cooldown runs from',
    ),
  outcome: z.custom<ObjectiveSyncFinished>().nullable().default(null),
  refusal: z.string().nullable().default(null),
  askedOn: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'The objective Sync now was pressed on, which a refusal is about',
    ),
  cooldownUntil: z.date().nullable().default(null),
  turnedAway: z
    .boolean()
    .default(false)
    .describe('Whether the cooldown is one Mission Control refused with'),
});

export type ObjectiveSyncButtonStateProps = z.input<
  typeof objectiveSyncButtonStatePropsSchema
>;

export interface ObjectiveSyncOpening {
  /** The moment the state was taken at, which its first view counts from. */
  now: Date;
  state: ObjectiveSyncButtonState;
}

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

  pressed(props: { now: Date; objectiveId: string }): ObjectiveSyncButtonState {
    return new ObjectiveSyncButtonState({
      waitingSince: props.now,
      pressedAt: props.now,
      askedOn: props.objectiveId,
    });
  }

  /**
   * Takes the action's answer. An accepted read starts the cooldown and keeps waiting. The page
   * counts it from the press, its closest estimate of when Mission Control received the request,
   * so a late answer doesn't push its end back. An answer to a post made without JavaScript has
   * no press to go by, and counts from `now`.
   */
  answered(answer: ObjectiveSyncAnswer, now: Date): ObjectiveSyncButtonState {
    const { message, retryAfterSeconds } = answer;
    if (retryAfterSeconds !== null) {
      return new ObjectiveSyncButtonState({
        cooldownUntil: new Date(now.getTime() + retryAfterSeconds * 1000),
        turnedAway: true,
      });
    }
    if (message !== null) {
      const { askedOn } = this.props;
      return new ObjectiveSyncButtonState({ refusal: message, askedOn });
    }
    const acceptedAt = this.props.pressedAt ?? now;
    return this.with({
      cooldownUntil: new Date(
        acceptedAt.getTime() + objectiveSyncCooldownMilliseconds,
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
    /** The objective on screen. */
    objectiveId: string;
  }): ObjectiveSyncView {
    const { now, lastSyncedAt, lastError, objectiveId } = props;
    const waiting = this.props.waitingSince !== null;
    const coolingSeconds = this.coolingSeconds(now);
    return {
      synced: ObjectiveSyncStatus.synced({
        lastSyncedAt: this.latestRead(lastSyncedAt),
        now,
      }),
      button: waiting ? ObjectiveSyncWording.BUSY : ObjectiveSyncWording.BUTTON,
      disabled: waiting || coolingSeconds > 0,
      notice: this.notice({ coolingSeconds, lastError, objectiveId }),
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
    objectiveId: string;
  }): ObjectiveSyncView['notice'] {
    const { refusal, askedOn, outcome, turnedAway } = this.props;
    if (refusal !== null && askedOn === props.objectiveId) {
      return { text: refusal, tone: 'failed', source: 'press' };
    }
    if (turnedAway && props.coolingSeconds > 0) {
      const text = ObjectiveSyncWording.tryAgain(props.coolingSeconds);
      return { text, tone: 'held', source: 'cooldown' };
    }
    if (outcome === null) {
      const text = props.lastError;
      return text === null ? null : { text, tone: 'failed', source: 'stored' };
    }
    const { message: text, status } = outcome;
    if (text === null) return null;
    const tone = status === 'skipped' ? 'held' : 'failed';
    return { text, tone, source: 'press' };
  }

  private with(
    changes: ObjectiveSyncButtonStateProps,
  ): ObjectiveSyncButtonState {
    return new ObjectiveSyncButtonState({ ...this.props, ...changes });
  }

  /**
   * How the button stands as the page renders: idle when there is no answer, and otherwise taking
   * the answer to a post made without JavaScript. The clock is read once, so a cooldown's first
   * count is the seconds Mission Control answered with.
   */
  static opened(props: {
    objectiveId: string;
    answer: ObjectiveSyncAnswer | null;
  }): ObjectiveSyncOpening {
    const { objectiveId, answer } = props;
    const now = new Date();
    const idle = new ObjectiveSyncButtonState({ askedOn: objectiveId });
    const state = answer === null ? idle : idle.answered(answer, now);
    return { now, state };
  }
}
