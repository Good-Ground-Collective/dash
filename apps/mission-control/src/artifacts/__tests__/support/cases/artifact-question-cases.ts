import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const { envelope, version } = ArtifactFixtures;

/** Tying artifacts to the question they are about, and reading them back with it. */
export class ArtifactQuestionCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactQuestionCases.linking(world);
    ArtifactQuestionCases.histories(world);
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

      await artifacts.linkQuestion({
        principalId: artifactPrincipals.first,
        artifactIds: [
          ArtifactFixtures.ARTIFACT_ID,
          ArtifactFixtures.OTHER_ARTIFACT_ID,
        ],
        questionId,
      });

      expect(
        (await artifacts.forQuestion({ questionId })).map(({ id }) => id),
      ).toEqual([ArtifactFixtures.ARTIFACT_ID]);
    });

    it('leaves an artifact tied to another question where it is', async () => {
      const { artifacts } = world();
      const first = await world().question();
      const second = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      const link = (questionId: string) =>
        artifacts.linkQuestion({
          principalId: artifactPrincipals.first,
          artifactIds: [ArtifactFixtures.ARTIFACT_ID],
          questionId,
        });

      await link(first);
      await link(second);
      await link(first);

      expect(await artifacts.forQuestion({ questionId: first })).toHaveLength(
        1,
      );
      expect(await artifacts.forQuestion({ questionId: second })).toEqual([]);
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
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.ARTIFACT_ID],
        questionId,
      });
      await artifacts.linkQuestion({
        principalId: artifactPrincipals.first,
        artifactIds: [ArtifactFixtures.OTHER_ARTIFACT_ID],
        questionId: elsewhere,
      });

      const histories = await artifacts.historiesForQuestions({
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
        await artifacts.historiesForQuestions({ questionIds: [] }),
      ).toEqual([]);
    });
  }
}
