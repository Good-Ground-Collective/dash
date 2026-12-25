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

/**
 * Where a new account's steps lead. Setup and an invite sign-up each mark the codes step, and both
 * then offer a second passkey, which protects the account whatever it may do in a workspace. A
 * person the codes gate sends to the codes step later carries no mark and isn't offered one.
 * Connect GitHub is only for those who may manage connections: an invited person goes home instead,
 * as does anyone whose active workspace doesn't let them.
 */
export class OnboardingRoute {
  /** Where Continue leads once codes are saved. An invited person keeps their mark. */
  static afterRecoveryCodes(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): string {
    if (url.searchParams.has(invitedParam)) {
      return `${secondPasskeyPath}?${invitedParam}`;
    }
    if (url.searchParams.has(onboardingParam)) return secondPasskeyPath;
    return OnboardingRoute.afterSecondPasskey(url, workspaces);
  }

  /** Where Continue and Skip lead from the second passkey step. */
  static afterSecondPasskey(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): string {
    return OnboardingRoute.skipsConnections(url, workspaces)
      ? '/'
      : connectGithubPath;
  }

  /** The codes step's place in first-run setup, or `undefined` for a person who isn't going through it. */
  static codesStep(
    url: { searchParams: Pick<URLSearchParams, 'has'> },
    workspaces: MyWorkspaces | null,
  ): string | undefined {
    if (url.searchParams.has(onboardingParam)) return 'Step 3 of 4';
    return OnboardingRoute.skipsConnections(url, workspaces)
      ? undefined
      : 'Step 3 of 4';
  }

  /** An invite sign-up isn't numbered, since it has no Connect GitHub to count towards. */
  static secondPasskeyStep(url: {
    searchParams: Pick<URLSearchParams, 'has'>;
  }): string {
    return url.searchParams.has(invitedParam)
      ? 'Optional'
      : 'Step 4 of 4 · optional';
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
