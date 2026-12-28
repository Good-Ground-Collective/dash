import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

const firstLinksItsArtifact = {
  workspaceId: foundingWorkspaceId,
  principalId: artifactPrincipals.first,
  artifactIds: [ArtifactFixtures.ARTIFACT_ID],
};

/** Tying artifacts to the question they are about, and reading them back with it. */
export class ArtifactQuestionCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactQuestionCases.linking(world);
    ArtifactQuestionCases.severalQuestions(world);
    ArtifactQuestionCases.histories(world);
    ArtifactQuestionCases.versionDescriptions(world);
  }

  private static linking(world: () => ArtifactWorld): void {
    it('ties the principal’s artifacts to the question and no one else’s', async () => {
      const { artifacts } = world();
      const questionId = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), {
          principalId: artifactPrincipals.second,
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      );

      const linked = await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.first,
        artifactIds: [
          ArtifactFixtures.ARTIFACT_ID,
          ArtifactFixtures.OTHER_ARTIFACT_ID,
        ],
        questionId,
      });

      expect(linked).toEqual([ArtifactFixtures.ARTIFACT_ID]);
      expect(
        (await artifacts.forQuestion({ questionId })).map(({ id }) => id),
      ).toEqual([ArtifactFixtures.ARTIFACT_ID]);
    });
  }

  private static severalQuestions(world: () => ArtifactWorld): void {
    it('attaches an artifact to more than one question', async () => {
      const { artifacts } = world();
      const first = await world().question();
      const second = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      const link = (questionId: string) =>
        artifacts.linkQuestion({
          workspaceId: foundingWorkspaceId,
          principalId: artifactPrincipals.first,
          artifactIds: [ArtifactFixtures.ARTIFACT_ID],
          questionId,
        });

      const firstLink = await link(first);
      const secondLink = await link(second);
      const again = await link(first);

      const linked = [ArtifactFixtures.ARTIFACT_ID];
      expect([firstLink, secondLink, again]).toEqual([linked, linked, linked]);
      expect(
        (await artifacts.forQuestion({ questionId: second })).map(
          ({ id }) => id,
        ),
      ).toEqual([ArtifactFixtures.ARTIFACT_ID]);
      expect(
        await artifacts.questionIdsOf({
          artifactId: ArtifactFixtures.ARTIFACT_ID,
        }),
      ).toEqual([first, second]);
    });

    it('reports every attached question that a history was asked for', async () => {
      const { artifacts } = world();
      const first = await world().question();
      const second = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      for (const questionId of [first, second]) {
        await artifacts.linkQuestion({ ...firstLinksItsArtifact, questionId });
      }

      const histories = await artifacts.historiesForQuestions({
        workspaceId: foundingWorkspaceId,
        questionIds: [first, second],
      });

      expect(histories).toHaveLength(1);
      expect(histories[0]?.questionIds).toEqual([first, second]);
    });

    it('does not attach another principal artifact', async () => {
      const { artifacts } = world();
      const questionId = await world().question();
      await artifacts.recordVersion(version(envelope(1)));

      const linked = await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.second,
        artifactIds: [ArtifactFixtures.ARTIFACT_ID],
        questionId,
      });

      expect(linked).toEqual([]);
      expect(await artifacts.forQuestion({ questionId })).toEqual([]);
    });
  }

  private static histories(world: () => ArtifactWorld): void {
    it('reads each artifact of the questions with its versions, oldest first', async () => {
      const { artifacts } = world();
      const questionId = await world().question();
      const elsewhere = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await artifacts.recordVersion(
        version(envelope(3), {
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      );
      await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.ARTIFACT_ID],
        questionId,
      });
      await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.OTHER_ARTIFACT_ID],
        questionId: elsewhere,
      });

      const histories = await artifacts.historiesForQuestions({
        workspaceId: foundingWorkspaceId,
        questionIds: [questionId],
      });

      expect(histories).toHaveLength(1);
      expect(histories[0]?.artifact.id).toBe(ArtifactFixtures.ARTIFACT_ID);
      expect(
        histories[0]?.versions.map(({ version: number }) => number),
      ).toEqual([1, 2]);
    });

    it('reads nothing for no questions', async () => {
      const { artifacts } = world();

      expect(
        await artifacts.historiesForQuestions({
          workspaceId: foundingWorkspaceId,
          questionIds: [],
        }),
      ).toEqual([]);
    });
  }

  private static versionDescriptions(world: () => ArtifactWorld): void {
    it('carries each version’s own title and kind', async () => {
      const { artifacts } = world();
      const questionId = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), { version: 2, title: 'B', kind: 'image' }),
      );
      await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.ARTIFACT_ID],
        questionId,
      });

      const [history] = await artifacts.historiesForQuestions({
        workspaceId: foundingWorkspaceId,
        questionIds: [questionId],
      });

      expect(
        history?.versions.map(({ title, kind }) => ({ title, kind })),
      ).toEqual([
        { title: 'Login screen', kind: 'html' },
        { title: 'B', kind: 'image' },
      ]);
      expect(history?.artifact).toMatchObject({ title: 'B', kind: 'image' });
    });
  }
}
