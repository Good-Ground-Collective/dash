import { randomUUID } from 'node:crypto';

import { beforeEach, describe, expect, it } from 'vitest';

import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
    await world.questions.closeUnanswered({
      id: questionId,
      outcome: 'cancelled',
      workspaceId: foundingWorkspaceId,
    });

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

describe('two questions about one artifact', () => {
  it('opens both once the artifact is accepted, and shows it on each', async () => {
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
    expect(
      await world.artifacts.historiesForQuestions({
        workspaceId: foundingWorkspaceId,
        questionIds: [first, second],
      }),
    ).toMatchObject([{ questionIds: [first, second] }]);
  });

  it('withdraws both when the artifact is rejected', async () => {
    const pending = await world.pending();
    const [first, second] = await world.race(pending);

    await world.reject(pending);

    expect(await world.questions.find(first)).toMatchObject({
      status: 'withdrawn',
    });
    expect(await world.questions.find(second)).toMatchObject({
      status: 'withdrawn',
    });
  });

  it('accepts an artifact an earlier question already carries', async () => {
    const pending = await world.pending();
    await world.hold([pending]);
    await world.accept(pending);
    const message = ArtifactMailboxFixtures.question({
      artifactIds: [pending.artifactId],
    });

    const checked = await world.gate.check({
      workspaceId: foundingWorkspaceId,
      principalId: world.principalId,
      message,
    });

    expect(checked).toEqual({ kind: 'checked' });
  });
});

describe('a question naming an artifact that is not its own to attach', () => {
  it('is refused when another key made the artifact', async () => {
    const pending = await world.pending();
    const message = ArtifactMailboxFixtures.question({
      artifactIds: [pending.artifactId],
    });

    const checked = await world.gate.check({
      workspaceId: foundingWorkspaceId,
      principalId: randomUUID(),
      message,
    });

    expect(checked).toEqual({
      kind: 'invalid',
      issues: [
        {
          path: 'payload.artifacts.0.artifactId',
          message: 'Not an artifact this key made.',
        },
      ],
    });
  });

  it('is refused when the artifact was made in another session', async () => {
    const pending = await world.pending();
    const message = ArtifactMailboxFixtures.question({
      artifactIds: [pending.artifactId],
    });
    message.payload.sessionId = 'another-session';

    const checked = await world.gate.check({
      workspaceId: foundingWorkspaceId,
      principalId: world.principalId,
      message,
    });

    expect(checked).toMatchObject({
      kind: 'invalid',
      issues: [{ message: 'Made in another session.' }],
    });
  });
});

describe('an open question whose artifact gets a rejected newer version', () => {
  it('keeps showing the accepted version with its own title and kind', async () => {
    const first = await world.pending({ title: 'A' });
    const questionId = await world.hold([first]);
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

describe('a question tied to an artifact while its version was being checked', () => {
  it('is opened, once, when the version settles accepted', async () => {
    const pending = await world.pending();
    const snapshot = await world.snapshot(pending);
    const questionId = await world.hold([pending]);

    await world.accept(pending, snapshot);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'open',
      needsYouItemId: expect.any(String),
    });
    expect(
      world.published.filter(({ type }) => type === 'needs-you.opened'),
    ).toHaveLength(1);
  });

  it('is withdrawn when the version settles rejected', async () => {
    const pending = await world.pending();
    const snapshot = await world.snapshot(pending);
    const questionId = await world.hold([pending]);

    await world.reject(pending, snapshot);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'withdrawn',
    });
  });

  it('is left alone when no question was tied to the artifact', async () => {
    const pending = await world.pending();

    await world.accept(pending, await world.snapshot(pending));

    expect(world.published).toEqual([]);
  });
});

describe('a settled version told to the gate again', () => {
  it('releases the held question when the first telling never got through', async () => {
    const pending = await world.pending();
    const questionId = await world.hold([pending]);
    await world.artifacts.markAccepted({ versionId: pending.versionId });

    await world.redeliver(pending);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'open',
      needsYouItemId: expect.any(String),
    });
  });

  it('withdraws the held question of a rejected version', async () => {
    const pending = await world.pending();
    const questionId = await world.hold([pending]);
    await world.artifacts.markRejected({
      versionId: pending.versionId,
      problems: [{ code: 'external-resource', message: 'Loads from outside.' }],
    });

    await world.redeliver(pending);

    expect(await world.questions.find(questionId)).toMatchObject({
      status: 'withdrawn',
    });
  });

  it('announces nothing a second time for a question already shown or closed', async () => {
    const shown = await world.pending();
    await world.hold([shown]);
    await world.accept(shown);
    const withdrawn = await world.pending();
    await world.hold([withdrawn]);
    await world.reject(withdrawn);
    const before = world.published.length;

    await world.redeliver(shown);
    await world.redeliver(withdrawn);

    expect(world.published).toHaveLength(before);
  });
});
