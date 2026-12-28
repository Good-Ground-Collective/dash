import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

const ticketUrl = 'https://github.com/acme/app/issues/11';
const refs = new Set(['acme/app#11']);

/** Finding the artifacts that point at tickets. */
export class ArtifactTicketCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactTicketCases.matching(world);
    ArtifactTicketCases.lookalikes(world);
    ArtifactTicketCases.questionTickets(world);
    ArtifactTicketCases.scoping(world);
    ArtifactTicketCases.ordering(world);
    ArtifactTicketCases.newestVersion(world);
    ArtifactTicketCases.orderedAt(world);
  }

  private static async accepted(
    world: ArtifactWorld,
    n: number,
    overrides: Parameters<typeof version>[1] = {},
  ): Promise<void> {
    await world.artifacts.recordVersion(version(envelope(n), overrides));
    await world.artifacts.markAccepted({ versionId: envelope(n) });
  }

  private static async attach(
    world: ArtifactWorld,
    questionId: string,
    artifactIds: string[],
  ): Promise<void> {
    await world.artifacts.linkQuestion({
      workspaceId: foundingWorkspaceId,
      principalId: artifactPrincipals.first,
      artifactIds,
      questionId,
    });
  }

  private static matching(world: () => ArtifactWorld): void {
    it('finds an artifact by its own ticket, however the URL is written, with its reporter and history', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: 'http://www.github.com/ACME/app/issues/11/' },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });

      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({
        ref: 'acme/app#11',
        reporterName: 'Agent one',
        history: {
          artifact: { id: ArtifactFixtures.ARTIFACT_ID },
          versions: [{ version: 1, status: 'accepted' }],
        },
      });
    });

    it('finds an artifact by its question’s ticket when it names none, and by its own before that', async () => {
      const aboutIt = await world().questionAbout(ticketUrl);
      await ArtifactTicketCases.accepted(world(), 1);
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        links: { ticket: 'https://github.com/acme/app/issues/12' },
      });
      await ArtifactTicketCases.attach(world(), aboutIt, [
        ArtifactFixtures.ARTIFACT_ID,
        ArtifactFixtures.OTHER_ARTIFACT_ID,
      ]);

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });

      expect(matches.map(({ history }) => history.artifact.id)).toEqual([
        ArtifactFixtures.ARTIFACT_ID,
      ]);
    });

    it('leaves out an artifact with no accepted version and one of another ticket', async () => {
      await world().artifacts.recordVersion(
        version(envelope(1), { links: { ticket: ticketUrl } }),
      );
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        links: { ticket: 'https://github.com/acme/app/issues/99' },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });

      expect(matches).toEqual([]);
    });
  }

  private static lookalikes(world: () => ArtifactWorld): void {
    it('does not take a ticket numbered like a longer one, or a repository that only looks alike', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: 'https://github.com/acme/app/issues/111' },
      });
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        links: { ticket: 'https://github.com/acme/my-app/issues/11' },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(['acme/app#11', 'acme/my_app#11']),
        limit: 20,
      });

      expect(matches).toEqual([]);
    });

    it('takes more tickets than Postgres has bind parameters', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(
          Array.from({ length: 5000 }, (_, index) => `acme/app#${index}`),
        ),
        limit: 20,
      });

      expect(matches.map(({ ref }) => ref)).toEqual(['acme/app#11']);
    });
  }

  private static questionTickets(world: () => ArtifactWorld): void {
    it('takes the ticket of the newest question the artifact is attached to that names one', async () => {
      const older = await world().questionAbout(
        'https://github.com/acme/app/issues/99',
      );
      const newer = await world().questionAbout(ticketUrl);
      const untitled = await world().question();
      await ArtifactTicketCases.accepted(world(), 1);
      for (const questionId of [older, newer, untitled]) {
        await ArtifactTicketCases.attach(world(), questionId, [
          ArtifactFixtures.ARTIFACT_ID,
        ]);
      }

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });

      expect(matches).toHaveLength(1);
      expect(matches[0]?.history.questionIds).toEqual([older, newer, untitled]);
    });
  }

  private static scoping(world: () => ArtifactWorld): void {
    it('finds the workspace’s artifacts and no other workspace’s', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        principalId: artifactPrincipals.elsewhere,
        workspaceId: otherArtifactWorkspaceId,
        links: { ticket: ticketUrl },
      });

      const founding = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });
      const other = await world().tickets.forTicketRefs({
        workspaceId: otherArtifactWorkspaceId,
        refs,
        limit: 20,
      });

      expect(founding.map(({ history }) => history.artifact.id)).toEqual([
        ArtifactFixtures.ARTIFACT_ID,
      ]);
      expect(other.map(({ history }) => history.artifact.id)).toEqual([
        ArtifactFixtures.OTHER_ARTIFACT_ID,
      ]);
    });

    it('finds nothing for no tickets', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(),
        limit: 20,
      });

      expect(matches).toEqual([]);
    });
  }

  private static ordering(world: () => ArtifactWorld): void {
    it('answers the newest first, at most the limit', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        links: { ticket: ticketUrl },
      });

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 1,
      });

      expect(matches.map(({ history }) => history.artifact.id)).toEqual([
        ArtifactFixtures.OTHER_ARTIFACT_ID,
      ]);
    });
  }

  private static newestVersion(world: () => ArtifactWorld): void {
    it('takes the ticket and the place in the order from the newest accepted version, not a pending upload', async () => {
      const otherTicket = new Set(['acme/app#12']);
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await ArtifactTicketCases.accepted(world(), 2, {
        artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        links: { ticket: ticketUrl },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await world().artifacts.recordVersion(
        version(envelope(3), {
          version: 2,
          links: { ticket: 'https://github.com/acme/app/issues/12' },
        }),
      );

      const forFirst = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });
      const forSecond = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: otherTicket,
        limit: 20,
      });

      expect(forFirst.map(({ history }) => history.artifact.id)).toEqual([
        ArtifactFixtures.OTHER_ARTIFACT_ID,
        ArtifactFixtures.ARTIFACT_ID,
      ]);
      expect(forSecond).toEqual([]);
    });
  }

  private static orderedAt(world: () => ArtifactWorld): void {
    it('reports when the newest accepted version was recorded, which a later pending version does not move', async () => {
      await ArtifactTicketCases.accepted(world(), 1, {
        links: { ticket: ticketUrl },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await world().artifacts.recordVersion(
        version(envelope(2), { version: 2, links: { ticket: ticketUrl } }),
      );

      const matches = await world().tickets.forTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs,
        limit: 20,
      });

      const [accepted] = await world().artifacts.versions({
        artifactId: ArtifactFixtures.ARTIFACT_ID,
      });
      expect(accepted?.version).toBe(1);
      expect(matches.map(({ orderedAt }) => orderedAt)).toEqual([
        accepted?.createdAt,
      ]);
    });
  }
}
