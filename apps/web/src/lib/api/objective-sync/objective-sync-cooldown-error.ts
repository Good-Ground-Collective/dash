import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** The objective's connection was just synced; another read may be asked for after the wait. */
export class ObjectiveSyncCooldownError extends MissionControlError {
  override name = 'ObjectiveSyncCooldownError';
  readonly retryAfterSeconds: number;

  constructor(props: { path: string; retryAfterSeconds: number }) {
    super({
      path: props.path,
      status: 429,
      code: 'OBJECTIVE_SYNC_COOLDOWN',
    });
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}
