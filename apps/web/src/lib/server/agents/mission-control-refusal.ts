import { MissionControlError } from '#lib/api/mission-control-error.ts';

const sharedRefusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to change this.'],
  [
    'AGENT_PROFILE_NOT_FOUND',
    'That agent is gone, or isn’t in this workspace.',
  ],
  ['NO_ACTIVE_WORKSPACE', 'No active workspace'],
]);

const unsaved = 'Mission Control didn’t save that. Try again.';

export interface MissionControlRefusalAnswer {
  status: number;
  message: string;
}

/** What an agent page says, and answers with, when Mission Control doesn’t make a change. */
export class MissionControlRefusal {
  /**
   * `refusals` words the codes only the caller's changes meet. A code neither knows is logged as
   * `Mission Control <failure>`, and a failure without an error status answers 502.
   */
  static of(props: {
    error: unknown;
    refusals: ReadonlyMap<string, string>;
    failure: string;
  }): MissionControlRefusalAnswer {
    const refused =
      props.error instanceof MissionControlError ? props.error : null;
    const code = refused?.code ?? '';

    const known = props.refusals.get(code) ?? sharedRefusals.get(code);
    if (known === undefined) {
      console.warn(`Mission Control ${props.failure}: ${String(props.error)}`);
    }

    const status = refused?.status ?? 502;
    return {
      status: status >= 400 && status < 600 ? status : 502,
      message: known ?? unsaved,
    };
  }
}
