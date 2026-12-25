import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import {
  adaInstallation,
  FakeProjectsTokenInspector,
  fakeToken,
  InMemoryProjectsTokenRepository,
  readOnlyInspection,
} from '#src/connections/__tests__/support/projects-token-support.ts';
import {
  ProjectsTokenConnectionNotFoundError,
  ProjectsTokenRateLimitedError,
  ProjectsTokenRefusedError,
} from '#src/connections/errors.ts';
import { WindowProjectsTokenThrottle } from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { VaultedProjectsTokens } from '#src/connections/services/projects-tokens/projects-tokens.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

class Held {
  /** Ada's personal connection and acme's, with a person allowed three token changes in a window. */
  static async started() {
    const connections = new InMemoryConnectionRepository();
    const personal = await connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: adaInstallation,
    });
    const organisation = await connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: acmeInstallation,
    });
    const inspector = new FakeProjectsTokenInspector();
    const rows = new InMemoryProjectsTokenRepository();
    const vault = new SealedProjectsTokenVault({
      tokens: rows,
      cipher: new AesGcmTokenCipher({
        secret: 'projects-secret-that-is-at-least-32-characters',
      }),
    });
    return {
      inspector,
      rows,
      vault,
      personalId: personal.id,
      organisationId: organisation.id,
      tokens: new VaultedProjectsTokens({
        connections,
        vault,
        inspectors: new Map([['github', inspector]]),
        throttle: new WindowProjectsTokenThrottle({
          windowSeconds: 900,
          perPerson: 3,
        }),
      }),
    };
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('VaultedProjectsTokens saving', () => {
  it('keeps a checked token sealed and reports its last four characters and scopes', async () => {
    const { tokens, vault, rows, personalId } = await Held.started();

    const saved = await tokens.save({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      token: fakeToken,
    });

    expect(saved).toEqual({
      set: true,
      lastFour: '6789',
      scopes: ['read:project'],
      warning: null,
    });
    expect(await vault.open({ connectionId: personalId })).toBe(fakeToken);
    expect(JSON.stringify([...rows.rows.values()])).not.toContain(fakeToken);
  });

  it('warns about a token that can do more than read Projects, and keeps it', async () => {
    const { tokens, inspector, personalId } = await Held.started();
    inspector.inspections.set(fakeToken, {
      ...readOnlyInspection,
      scopes: ['repo', 'read:project'],
      broaderScopes: ['repo'],
    });

    const saved = await tokens.save({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      token: fakeToken,
    });

    expect(saved).toMatchObject({
      set: true,
      scopes: ['repo', 'read:project'],
      warning: expect.stringMatching(/repo.*just read:project/u),
    });
  });

  it('matches the account login without regard to case, and replaces the earlier token', async () => {
    const { tokens, inspector, vault, personalId } = await Held.started();
    const second = 'ghp_secondProjectsToken9876543210';
    inspector.inspections.set(fakeToken, {
      ...readOnlyInspection,
      login: 'Ada',
    });
    inspector.inspections.set(second, readOnlyInspection);
    const save = async (token: string) =>
      tokens.save({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        connectionId: personalId,
        token,
      });

    await save(fakeToken);
    const replaced = await save(second);

    expect(replaced.lastFour).toBe('3210');
    expect(await vault.open({ connectionId: personalId })).toBe(second);
  });
});

describe('VaultedProjectsTokens refusals', () => {
  it.each([
    {
      case: 'a token GitHub rejects',
      inspection: undefined,
      message: /rejected that token/u,
    },
    {
      case: 'a token of another account',
      inspection: { ...readOnlyInspection, login: 'grace' },
      message: /belongs to grace, not ada/u,
    },
    {
      case: 'a fine-grained token',
      inspection: {
        ...readOnlyInspection,
        kind: 'fine-grained' as const,
        scopes: [],
        readsProjects: false,
      },
      message: /fine-grained token/u,
    },
    {
      case: 'a classic token without a Projects scope',
      inspection: {
        ...readOnlyInspection,
        scopes: ['repo'],
        readsProjects: false,
        broaderScopes: ['repo'],
      },
      message: /can’t read Projects.*read:project/u,
    },
  ])('refuses $case and keeps nothing', async ({ inspection, message }) => {
    const { tokens, inspector, rows, personalId } = await Held.started();
    inspector.inspections.clear();
    if (inspection !== undefined) {
      inspector.inspections.set(fakeToken, inspection);
    }

    const refusal = tokens.save({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      token: fakeToken,
    });

    await expect(refusal).rejects.toThrow(ProjectsTokenRefusedError);
    await expect(refusal).rejects.toThrow(message);
    await expect(refusal).rejects.not.toThrow(fakeToken);
    expect(rows.rows.size).toBe(0);
  });
});

describe('VaultedProjectsTokens account kinds', () => {
  it('takes no token for an organisation’s connection, and never asks the provider', async () => {
    const { tokens, inspector, organisationId } = await Held.started();

    await expect(
      tokens.save({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        connectionId: organisationId,
        token: fakeToken,
      }),
    ).rejects.toThrow(/Only a personal account/u);
    expect(inspector.inspected).toEqual([]);
  });
});

describe('VaultedProjectsTokens ownership and limits', () => {
  it('knows nothing of a connection for another workspace', async () => {
    const { tokens, inspector, rows, personalId } = await Held.started();
    const asGrace = {
      userId: graceId,
      workspaceId: graceWorkspaceId,
      connectionId: personalId,
    };

    await expect(tokens.status(asGrace)).rejects.toThrow(
      ProjectsTokenConnectionNotFoundError,
    );
    await expect(tokens.save({ ...asGrace, token: fakeToken })).rejects.toThrow(
      ProjectsTokenConnectionNotFoundError,
    );
    await expect(tokens.remove(asGrace)).rejects.toThrow(
      ProjectsTokenConnectionNotFoundError,
    );
    expect(inspector.inspected).toEqual([]);
    expect(rows.rows.size).toBe(0);
  });
});

describe('VaultedProjectsTokens removal and limits', () => {
  it('removes the token, and removing none is not an error', async () => {
    const { tokens, rows, personalId } = await Held.started();
    const own = {
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
    };
    await tokens.save({ ...own, token: fakeToken });

    expect(await tokens.remove(own)).toEqual({
      set: false,
      lastFour: null,
      scopes: [],
    });
    expect(await tokens.remove(own)).toMatchObject({ set: false });
    expect(rows.rows.size).toBe(0);
  });

  it('counts saves and removals together against one person’s window, and lets the next window through', async () => {
    const { tokens, personalId } = await Held.started();
    const own = {
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
    };
    await tokens.remove(own);
    await tokens.save({ ...own, token: fakeToken });
    await tokens.remove(own);

    await expect(tokens.remove(own)).rejects.toThrow(
      ProjectsTokenRateLimitedError,
    );
    await expect(tokens.status(own)).resolves.toMatchObject({ set: false });

    vi.setSystemTime(fixedNow.getTime() + 15 * 60 * 1000);

    await expect(tokens.remove(own)).resolves.toMatchObject({ set: false });
  });
});
