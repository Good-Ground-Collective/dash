import { describe, expect, it } from 'vitest';

import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InstallationInOtherWorkspaceError } from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';

/** The rules every connection repository keeps between workspaces. */
export class ConnectionWorkspaceCases {
  /** `held` and `other` are workspaces that exist wherever `repository` stores, and `maker` a person there. Neither workspace holds installation 7. */
  static define(
    subject: () => {
      repository: ConnectionRepository;
      held: string;
      other: string;
      maker: string;
    },
  ): void {
    const install = async (workspaceId: string) =>
      subject().repository.saveOwned({
        provider: 'github',
        workspaceId,
        connectedBy: subject().maker,
        installation: { ...acmeInstallation, externalId: '7' },
      });
    const listed = async (workspaceId: string) =>
      (
        await subject().repository.listOwned({
          provider: 'github',
          workspaceId,
        })
      ).filter(({ installationId }) => installationId === '7');

    describe('between workspaces', () => {
      it('refuses a second workspace the installation and leaves the first one’s row alone', async () => {
        const first = await install(subject().held);

        await expect(
          subject().repository.saveOwned({
            provider: 'github',
            workspaceId: subject().other,
            connectedBy: subject().maker,
            installation: {
              ...acmeInstallation,
              externalId: '7',
              repositories: [],
            },
          }),
        ).rejects.toBeInstanceOf(InstallationInOtherWorkspaceError);

        await expect(listed(subject().held)).resolves.toEqual([first]);
        await expect(listed(subject().other)).resolves.toEqual([]);
      });

      it('gives the installation to one of two workspaces installing at once', async () => {
        const settled = await Promise.allSettled([
          install(subject().held),
          install(subject().other),
        ]);

        expect(settled.map(({ status }) => status).toSorted()).toEqual([
          'fulfilled',
          'rejected',
        ]);
      });

      it('finds a connection and counts a provider as connected only in its own workspace', async () => {
        const { id } = await install(subject().held);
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
          repository.connectionIdsFor({
            provider: 'github',
            installationIds: ['7'],
          }),
        ).resolves.toEqual(
          new Map([['7', { connectionId: id, workspaceId: held }]]),
        );
      });
    });
  }
}
