import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DrizzleArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { GateThumbnails } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-thumbnails.ts';
import { ArtifactGateRetry } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-retry.ts';
import { ArtifactGateComments } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-comments.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: ArtifactGateWorld;
let comments: ArtifactGateComments;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_question_artifact_gate',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

beforeEach(async () => {
  await store?.reset();
  if (store !== undefined) {
    world = ArtifactGateWorld.onPostgres(store);
    comments = new ArtifactGateComments(
      new DrizzleArtifactComments({ database: store.database }),
    );
  }
});

describe.skipIf(databaseUrl === null)(
  'PublishingQuestionArtifactGate on Postgres',
  () => {
    it('holds a question, then opens its item with the accepted artifacts', async () => {
      const pending = await world.pending();
      const questionId = await world.hold([pending]);
      const held = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });

      await world.accept(pending);

      expect(held).toEqual([]);
      const [item] = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(item).toMatchObject({
        kind: 'needs_input',
        asks: [
          {
            questionId,
            artifacts: [
              {
                artifactId: pending.artifactId,
                version: 1,
                versions: 1,
                variants: [{ key: 'a' }, { key: 'b' }],
              },
            ],
          },
        ],
      });
      expect(world.published).toMatchObject([
        { type: 'needs-you.opened', data: { id: item?.id } },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingQuestionArtifactGate on Postgres thumbnails',
  () => {
    it('carries each variant’s thumbnails, from its finished renders, in the listing and the announcement', async () => {
      const pending = await world.pending();
      await world.hold([pending]);
      await GateThumbnails.finish({ renders: world.renders, pending });

      await world.accept(pending);

      const { url } = GateThumbnails;
      const thumbnails = {
        asks: [
          {
            artifacts: [
              {
                variants: [
                  {
                    key: 'a',
                    thumbnails: {
                      compact: url('a', 'compact'),
                      wide: url('a', 'wide'),
                    },
                  },
                  {
                    key: 'b',
                    thumbnails: {
                      compact: url('b', 'compact'),
                      wide: url('b', 'wide'),
                    },
                  },
                ],
              },
            ],
          },
        ],
      };
      expect(
        await world.items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toMatchObject([thumbnails]);
      expect(world.published).toMatchObject([
        { type: 'needs-you.opened', data: thumbnails },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingQuestionArtifactGate on Postgres comments and rejections',
  () => {
    it('counts the open comments on each artifact it opens and lists', async () => {
      const pending = await world.pending();
      await world.hold([pending]);
      await comments.leave(pending, { resolved: false });
      await comments.leave(pending, { resolved: false });
      await comments.leave(pending, { resolved: true });

      await world.accept(pending);

      const counted = { asks: [{ artifacts: [{ openComments: 2 }] }] };
      expect(
        await world.items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toMatchObject([counted]);
      expect(world.published).toMatchObject([
        { type: 'needs-you.opened', data: counted },
      ]);
    });

    it('withdraws a held question when its artifact is rejected', async () => {
      const pending = await world.pending();
      const questionId = await world.hold([pending]);

      await world.reject(pending);

      expect(await world.questions.find(questionId)).toMatchObject({
        status: 'withdrawn',
        answeredIn: null,
        needsYouItemId: null,
      });
      expect(
        await world.items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toEqual([]);
      expect(world.published.map(({ type }) => type)).toEqual([
        'question.closed',
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingAgentQuestionIngest on Postgres, retrying a held question',
  () => {
    it('ties the stored question to its own artifacts when a retry under its id lists others', async () => {
      const retry = new ArtifactGateRetry(world);
      const own = await world.pending({ title: 'Own' });
      const other = await world.pending({ title: 'Other' });
      const questionId = await retry.stopPartWay(own);
      await world.accept(own);
      await world.accept(other);

      const results = await retry.redeliverAbout(questionId, other);

      expect(results).toEqual([{ outcome: 'duplicate', questionId }]);
      expect(
        await world.artifacts.questionIdsOf({ artifactId: own.artifactId }),
      ).toEqual([questionId]);
      expect(
        await world.artifacts.questionIdsOf({ artifactId: other.artifactId }),
      ).toEqual([]);
      expect(
        await world.items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toMatchObject([
        { asks: [{ questionId, artifacts: [{ artifactId: own.artifactId }] }] },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingQuestionArtifactGate on Postgres, racing and revising',
  () => {
    it('opens both questions that name one artifact, each showing it', async () => {
      const pending = await world.pending();
      const [first, second] = await world.race(pending);

      await world.accept(pending);

      expect(await world.questions.find(first)).toMatchObject({
        status: 'open',
        needsYouItemId: expect.any(String),
      });
      expect(await world.questions.find(second)).toMatchObject({
        status: 'open',
        needsYouItemId: expect.any(String),
      });
      const [item] = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(item).toMatchObject({
        asks: [
          { artifacts: [{ artifactId: pending.artifactId }] },
          { artifacts: [{ artifactId: pending.artifactId }] },
        ],
      });
    });

    it('keeps showing the accepted version’s title and kind after a newer one is rejected', async () => {
      const first = await world.pending({ title: 'A' });
      await world.hold([first]);
      await world.accept(first);
      const second = await world.revise(first, { title: 'B', kind: 'image' });
      await world.reject(second);

      const [item] = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });

      expect(item).toMatchObject({
        asks: [
          {
            artifacts: [{ title: 'A', kind: 'html', version: 1, versions: 1 }],
          },
        ],
      });
    });
  },
);
