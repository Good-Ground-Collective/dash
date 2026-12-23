import type {
  GithubAppPermission,
  GithubAppRejection,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';

const refusals = {
  keyMismatch: 'Key doesn’t match this App',
  installationNotFound: 'Installation not found',
  suspended: 'Installation suspended',
  missingPermissions: 'Missing permissions',
  unrecognised: 'GitHub refused this App',
} satisfies Record<GithubAppRejection['reason'], string>;

/** What the Identity section of an agent page says. */
export class IdentityWording {
  static refusal(reason: GithubAppRejection['reason']): string {
    return refusals[reason];
  }

  static permission({ permission, access }: GithubAppPermission): string {
    return `${permission} (${access})`;
  }
}
