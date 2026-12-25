import { describe, expect, it } from 'vitest';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import {
  invitedRecoveryCodesPath,
  OnboardingRoute,
  onboardingRecoveryCodesPath,
} from '#lib/auth/onboarding-route.ts';

class Visitor {
  static at(path: string): URL {
    return new URL(path, 'https://dash.test');
  }

  static workspacesGranting(permissions: string[]): MyWorkspaces {
    return {
      workspaces: [{ id: 'w1', name: 'Engines', role: 'any', permissions }],
      activeWorkspaceId: 'w1',
    };
  }
}

const during = Visitor.at(onboardingRecoveryCodesPath);
const later = Visitor.at('/setup/recovery-codes');
const invited = Visitor.at(invitedRecoveryCodesPath);
const manager = Visitor.workspacesGranting(['connections:manage']);
const member = Visitor.workspacesGranting([]);
const nowhere: MyWorkspaces = { ...member, activeWorkspaceId: null };
const invitedSecondPasskey = '/setup/second-passkey?invited';

describe('OnboardingRoute after the codes step', () => {
  it.each([
    ['during setup', during, manager, '/setup/second-passkey'],
    ['during setup, workspaces unknown', during, null, '/setup/second-passkey'],
    [
      'during setup, unable to connect',
      during,
      member,
      '/setup/second-passkey',
    ],
    ['invited', invited, member, invitedSecondPasskey],
    ['invited, workspaces unknown', invited, null, invitedSecondPasskey],
    ['invited, as a manager', invited, manager, invitedSecondPasskey],
    ['later', later, manager, '/setup/github'],
    ['later, workspaces unknown', later, null, '/setup/github'],
    ['later, with no active workspace', later, nowhere, '/setup/github'],
    ['later, unable to manage connections', later, member, '/'],
  ])('leads a person %s to %s', (_name, url, workspaces, next) => {
    expect(OnboardingRoute.afterRecoveryCodes(url, workspaces)).toBe(next);
  });
});

describe('OnboardingRoute after the second passkey step', () => {
  const afterSetup = Visitor.at('/setup/second-passkey');
  const afterInvite = Visitor.at(invitedSecondPasskey);

  it.each([
    ['who set Dash up', afterSetup, manager, '/setup/github'],
    ['with unknown workspaces', afterSetup, null, '/setup/github'],
    ['with no active workspace', afterSetup, nowhere, '/setup/github'],
    ['unable to manage connections', afterSetup, member, '/'],
    ['who was invited', afterInvite, null, '/'],
    ['invited as a manager', afterInvite, manager, '/'],
  ])('leads a person %s to %s', (_name, url, workspaces, next) => {
    expect(OnboardingRoute.afterSecondPasskey(url, workspaces)).toBe(next);
  });
});

describe('OnboardingRoute step labels', () => {
  it('counts both steps for someone going through setup, whatever they may do', () => {
    expect(OnboardingRoute.codesStep(during, manager)).toBe('Step 3 of 4');
    expect(OnboardingRoute.codesStep(during, member)).toBe('Step 3 of 4');
    expect(
      OnboardingRoute.secondPasskeyStep(Visitor.at('/setup/second-passkey')),
    ).toBe('Step 4 of 4 · optional');
  });

  it('counts neither for an invited person', () => {
    expect(OnboardingRoute.codesStep(invited, null)).toBeUndefined();
    expect(OnboardingRoute.codesStep(invited, manager)).toBeUndefined();
    expect(
      OnboardingRoute.secondPasskeyStep(Visitor.at(invitedSecondPasskey)),
    ).toBe('Optional');
  });

  it('counts the codes step later only for someone who may connect GitHub', () => {
    expect(OnboardingRoute.codesStep(later, null)).toBe('Step 3 of 4');
    expect(OnboardingRoute.codesStep(later, member)).toBeUndefined();
  });
});
