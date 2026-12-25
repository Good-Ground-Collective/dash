import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';

const onboardingParam = 'onboarding';
const invitedParam = 'invited';

/** The codes step as setup opens it, marked as part of first-run onboarding. */
export const onboardingRecoveryCodesPath = `/setup/recovery-codes?${onboardingParam}`;

/** The codes step as an invite sign-up opens it. */
export const invitedRecoveryCodesPath = `/setup/recovery-codes?${invitedParam}`;

export const secondPasskeyPath = '/setup/second-passkey';

/** The Connect GitHub step, which follows the codes step and the second passkey step. */
export const connectGithubPath = '/setup/github';

/** Where Continue and Skip lead from the second passkey step. */
export const afterSecondPasskeyPath = connectGithubPath;

/**
 * Where the recovery codes step leads. Only setup marks it as part of onboarding, so a person the
 * codes gate sends there later skips the second passkey step and goes straight to Connect GitHub.
 * Connections are for those who may manage them, so an invited person goes home instead, as does
 * anyone whose active workspace doesn't let them.
 */
export class OnboardingRoute {
  /** Where Continue leads once codes are saved. */
  static afterRecoveryCodes(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): string {
    if (OnboardingRoute.skipsConnections(url, workspaces)) return '/';
    return url.searchParams.has(onboardingParam)
      ? secondPasskeyPath
      : connectGithubPath;
  }

  /** The codes step's place in first-run setup, or `undefined` for a person who isn't going through it. */
  static codesStep(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): string | undefined {
    return OnboardingRoute.skipsConnections(url, workspaces)
      ? undefined
      : 'Step 3 of 4';
  }

  /** An unknown active workspace doesn't count against the person. */
  private static skipsConnections(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): boolean {
    if (url.searchParams.has(invitedParam)) return true;
    const active = workspaces?.workspaces.find(
      ({ id }) => id === workspaces.activeWorkspaceId,
    );
    return (
      active !== undefined && !active.permissions.includes('connections:manage')
    );
  }
}
