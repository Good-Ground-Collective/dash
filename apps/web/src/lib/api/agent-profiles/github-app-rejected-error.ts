import type { GithubAppRejection } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** GitHub’s answers show the App is unfit, so Mission Control stored nothing. */
export class GithubAppRejectedError extends MissionControlError {
  override name = 'GithubAppRejectedError';
  readonly rejection: GithubAppRejection;

  constructor(props: { path: string; rejection: GithubAppRejection }) {
    super({ path: props.path, status: 422, code: 'GITHUB_APP_REJECTED' });
    this.rejection = props.rejection;
  }
}
