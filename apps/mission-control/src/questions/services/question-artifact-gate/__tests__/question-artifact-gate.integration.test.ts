import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: ArtifactGateWorld;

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
  }
});

describe.skipIf(databaseUrl === null)(
  'PublishingQuestionArtifactGate on Postgres',
  () => {
    it('holds a question, then opens its item with the accepted artifacts', async () => {
      const pending = await world.pending();
      const questionId = await world.hold([pending]);
      const held = await world.items.listOpen({ userId: questionIds.ada });

      await world.accept(pending);

      expect(held).toEqual([]);
      const [item] = await world.items.listOpen({ userId: questionIds.ada });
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

    it('withdraws a held question when its artifact is rejected', async () => {
      const pending = await world.pending();
      const questionId = await world.hold([pending]);

      await world.reject(pending);

      expect(await world.questions.find(questionId)).toMatchObject({
        status: 'withdrawn',
        answeredIn: null,
        needsYouItemId: null,
      });
      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual(
        [],
      );
      expect(world.published.map(({ type }) => type)).toEqual([
        'question.closed',
      ]);
    });
  },
);
