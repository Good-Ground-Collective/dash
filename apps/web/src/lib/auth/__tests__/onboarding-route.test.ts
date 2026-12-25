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

  static acting(permissions: string[]): MyWorkspaces {
    return {
      workspaces: [{ id: 'w1', name: 'Engines', role: 'any', permissions }],
      activeWorkspaceId: 'w1',
    };
  }
}

const during = Visitor.at(onboardingRecoveryCodesPath);
const later = Visitor.at('/setup/recovery-codes');
const invited = Visitor.at(invitedRecoveryCodesPath);
const manager = Visitor.acting(['connections:manage']);
const nowhere: MyWorkspaces = {
  ...Visitor.acting([]),
  activeWorkspaceId: null,
};

describe('OnboardingRoute after the codes step', () => {
  it.each([
    ['during setup', during, manager, '/setup/second-passkey'],
    ['later', later, manager, '/setup/github'],
    ['during setup, workspaces unknown', during, null, '/setup/second-passkey'],
    ['later, workspaces unknown', later, null, '/setup/github'],
    ['later, with no active workspace', later, nowhere, '/setup/github'],
    ['invited', invited, null, '/'],
    ['invited, as a manager of connections', invited, manager, '/'],
    ['unable to manage connections', later, Visitor.acting([]), '/'],
    ['unable to manage them, during setup', during, Visitor.acting([]), '/'],
  ])('leads a person %s to %s', (_name, url, workspaces, next) => {
    expect(OnboardingRoute.afterRecoveryCodes(url, workspaces)).toBe(next);
  });
});

describe('OnboardingRoute step label', () => {
  it('counts the step for someone going through setup', () => {
    expect(OnboardingRoute.codesStep(during, manager)).toBe('Step 3 of 4');
    expect(OnboardingRoute.codesStep(later, null)).toBe('Step 3 of 4');
  });

  it('counts none for an invited person', () => {
    expect(OnboardingRoute.codesStep(invited, null)).toBeUndefined();
    expect(
      OnboardingRoute.codesStep(later, Visitor.acting([])),
    ).toBeUndefined();
  });
});
