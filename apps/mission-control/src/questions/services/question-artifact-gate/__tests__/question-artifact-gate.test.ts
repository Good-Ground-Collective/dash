import { beforeEach, describe, expect, it } from 'vitest';

import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';

let world: ArtifactGateWorld;

beforeEach(async () => {
  world = await ArtifactGateWorld.inMemory();
});

describe('a question held for artifacts still being checked', () => {
  it('stays unseen while an artifact is pending', async () => {
    const questionId = await world.hold([await world.pending()]);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'open',
      needsYouItemId: null,
    });
    expect(world.published).toEqual([]);
  });

  it('is left alone once the question has been closed some other way', async () => {
    const pending = await world.pending();
    const questionId = await world.hold([pending]);
    await world.questions.close(questionId, 'cancelled', null);

    await world.accept(pending);

    expect(world.published).toEqual([]);
    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'cancelled',
      needsYouItemId: null,
    });
  });
});

describe('a question held until its last artifact is accepted', () => {
  it('opens its item, announced once, with every artifact', async () => {
    const first = await world.pending();
    const second = await world.pending();
    const questionId = await world.hold([first, second]);

    await world.accept(first);
    const afterFirst = world.published.length;
    await world.accept(second);

    expect(afterFirst).toBe(0);
    expect(world.published).toMatchObject([
      {
        type: 'needs-you.opened',
        data: {
          kind: 'needs_input',
          asks: [
            {
              questionId,
              artifacts: expect.arrayContaining([
                expect.objectContaining({ artifactId: first.artifactId }),
                expect.objectContaining({ artifactId: second.artifactId }),
              ]),
            },
          ],
        },
      },
    ]);
    expect(await world.questions.find(questionId)).toMatchObject({
      needsYouItemId: expect.any(String),
    });
  });

  it('is withdrawn, never opened, when an artifact is rejected', async () => {
    const pending = await world.pending();
    const questionId = await world.hold([pending]);

    await world.reject(pending);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'withdrawn',
      needsYouItemId: null,
    });
    expect(world.published.map(({ type }) => type)).toEqual([
      'question.closed',
    ]);
  });
});
