import { describe, expect, it } from 'vitest';

import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InstallationInOtherWorkspaceError } from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';

const stranger = '00000000-0000-4000-8000-0000000000ff';

/** A repository and what it already stores. `held` and `other` are workspaces there and `maker` a person, and neither workspace holds installation 7. */
interface ConnectionWorkspaces {
  repository: ConnectionRepository;
  held: string;
  other: string;
  maker: string;
  makerOf: (connectionId: string) => Promise<string | undefined>;
}

/** The rules every connection repository keeps between workspaces. */
export class ConnectionWorkspaceCases {
  /** `held` and `other` are workspaces that exist wherever `repository` stores, and `maker` a person there. Neither workspace holds installation 7. */
  static define(subject: () => ConnectionWorkspaces): void {
    describe('installing between workspaces', () => {
      ConnectionWorkspaceCases.installs(subject);
    });
    describe('reading between workspaces', () => {
      ConnectionWorkspaceCases.reads(subject);
    });
  }

  private static installs(subject: () => ConnectionWorkspaces): void {
    const listed = async (workspaceId: string) =>
      (
        await subject().repository.listOwned({
          provider: 'github',
          workspaceId,
        })
      ).filter(({ installationId }) => installationId === '7');

    it('refuses a second workspace the installation and leaves the first one’s row alone', async () => {
      const first = await ConnectionWorkspaceCases.install(
        subject,
        subject().held,
      );

      await expect(
        subject().repository.saveOwned({
          provider: 'github',
          workspaceId: subject().other,
          connectedBy: stranger,
          installation: {
            ...acmeInstallation,
            externalId: '7',
            repositories: [],
          },
        }),
      ).rejects.toBeInstanceOf(InstallationInOtherWorkspaceError);

      await expect(listed(subject().held)).resolves.toEqual([first]);
      await expect(subject().makerOf(first.id)).resolves.toBe(subject().maker);
      await expect(listed(subject().other)).resolves.toEqual([]);
    });

    it('gives the installation to one of two workspaces installing at once', async () => {
      const settled = await Promise.allSettled([
        ConnectionWorkspaceCases.install(subject, subject().held),
        ConnectionWorkspaceCases.install(subject, subject().other),
      ]);

      expect(settled.map(({ status }) => status).toSorted()).toEqual([
        'fulfilled',
        'rejected',
      ]);
    });
  }

  private static reads(subject: () => ConnectionWorkspaces): void {
    it('finds a connection and counts a provider as connected only in its own workspace', async () => {
      const { id } = await ConnectionWorkspaceCases.install(
        subject,
        subject().held,
      );
      const { repository, held, other } = subject();

      await expect(
        repository.findOwnedBy({ connectionId: id, workspaceId: held }),
      ).resolves.toMatchObject({ id });
      await expect(
        repository.findOwnedBy({ connectionId: id, workspaceId: other }),
      ).resolves.toBeNull();
      await expect(
        repository.exists({ provider: 'github', workspaceId: other }),
      ).resolves.toBe(false);
      await expect(
        repository.connectionsForInstallations({
          provider: 'github',
          installationIds: ['7'],
        }),
      ).resolves.toEqual(
        new Map([['7', { connectionId: id, workspaceId: held }]]),
      );
    });
  }

  private static async install(
    subject: () => ConnectionWorkspaces,
    workspaceId: string,
  ) {
    return subject().repository.saveOwned({
      provider: 'github',
      workspaceId,
      connectedBy: subject().maker,
      installation: { ...acmeInstallation, externalId: '7' },
    });
  }
}
