import type {
  GithubAppPermission,
  GithubAppRejection,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';

const refusals = {
  key_mismatch: 'Key doesn’t match this App',
  installation_not_found: 'Installation not found',
  suspended: 'Installation suspended',
  missing_permissions: 'Missing permissions',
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
