import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** The person already has an unended mission on the objective; `threadId` is its chat. */
export class MissionAlreadyRunningError extends MissionControlError {
  override name = 'MissionAlreadyRunningError';
  readonly threadId: string;

  constructor(props: { path: string; threadId: string }) {
    super({
      path: props.path,
      status: 409,
      code: 'MISSION_ALREADY_RUNNING',
    });
    this.threadId = props.threadId;
  }
}
