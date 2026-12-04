import type { ActivityRepository } from '@dash/integrations-core';

import type { ConditionalRead } from '#src/services/github-guest/github-conditional-reads.ts';

const unseenPrefix = 'unreadable:';

const singleSignOn =
  'If the organization uses SAML single sign-on, authorize the token for it.';

/** Why a person's token could not read a watched repository's default branch, worded for the person. */
export class UnreadableDefaultBranch {
  /** A repository known only by its name, which GitHub would not show to the token. Dash has no id for it, so it is keyed by its lower-cased name. */
  static repository(props: {
    fullName: string;
    refusal: Exclude<ConditionalRead<unknown>['outcome'], 'read'>;
  }): ActivityRepository {
    return {
      provider: 'github',
      externalId: `${unseenPrefix}${props.fullName.toLowerCase()}`,
      url: `https://github.com/${props.fullName}`,
      fullName: props.fullName,
      defaultBranch: null,
      archived: false,
      unreadableReason:
        props.refusal === 'refused'
          ? `GitHub refused to show this repository to your token. ${singleSignOn}`
          : 'GitHub shows your token no such repository. It may be private beyond the token’s access, renamed or deleted.',
    };
  }

  /** Whether the repository is one {@link UnreadableDefaultBranch.repository} made up for a name GitHub would not show, so there is nothing of it to read. */
  static isUnseen(repository: ActivityRepository): boolean {
    return repository.externalId.startsWith(unseenPrefix);
  }

  static branchHidden(): string {
    return `GitHub would not show this repository’s default branch to your token. ${singleSignOn}`;
  }

  /** Why a head's checks stay unknown, or null when they were read. A failing check outranks what could not be read, so it leaves no reason. */
  static checksReason(props: {
    readable: boolean;
    failing: boolean;
    checks: readonly { state: string }[];
  }): string | null {
    const failing =
      props.failing || props.checks.some(({ state }) => state === 'failure');
    return props.readable || failing
      ? null
      : `GitHub would not show this default branch’s check runs or statuses to your token, which needs the repo scope. ${singleSignOn}`;
  }
}
