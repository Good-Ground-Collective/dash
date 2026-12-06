import { beforeEach, describe, expect, it } from 'vitest';

import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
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

describe('two questions racing for one artifact', () => {
  it('never opens the one that lost, and still opens the one that won', async () => {
    const pending = await world.pending();
    const [winner, loser] = await world.race(pending);

    await world.accept(pending);

    expect(await world.questions.find(loser)).toMatchObject({
      status: 'withdrawn',
      needsYouItemId: null,
    });
    expect(await world.questions.find(winner)).toMatchObject({
      status: 'open',
      needsYouItemId: expect.any(String),
    });
    expect(
      world.published.filter(({ type }) => type === 'needs-you.opened'),
    ).toHaveLength(1);
    expect(
      world.published.filter(({ type }) => type === 'question.closed'),
    ).toHaveLength(1);
  });
});

describe('an open question whose artifact gets a rejected newer version', () => {
  it('keeps showing the accepted version with its own title and kind', async () => {
    const first = await world.pending({ title: 'A' });
    const questionId = await world.hold([first]);
    await world.accept(first);
    const second = await world.revise(first, { title: 'B', kind: 'image' });
    await world.reject(second);

    const [item] = await world.items.listOpen({ userId: questionIds.ada });

    expect(item).toMatchObject({
      asks: [
        {
          questionId,
          artifacts: [
            {
              artifactId: first.artifactId,
              title: 'A',
              kind: 'html',
              version: 1,
              versions: 1,
              variants: [{ key: 'a' }, { key: 'b' }],
            },
          ],
        },
      ],
    });
  });
});
