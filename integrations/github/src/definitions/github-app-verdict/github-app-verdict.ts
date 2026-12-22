import type { GithubAppPermission } from '#src/definitions/github-app-permissions/github-app-required-permissions.ts';

/** Whether an App's credentials and installation are fit to work with, and if not, why. */
export type GithubAppVerdict =
  | { ok: true; appSlug: string; botLogin: string }
  | {
      ok: false;
      reason: 'key_mismatch' | 'installation_not_found' | 'suspended';
    }
  | {
      ok: false;
      reason: 'missing_permissions';
      missing: readonly GithubAppPermission[];
    };
