import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { OwnerArtifactCards } from '#src/questions/__tests__/support/artifacts/owner-artifact-cards.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: QuestionsHarness;
let scenario: ArtifactScenario;
let owned: OwnerArtifactCards;
let adaId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  scenario = new ArtifactScenario({ served });
  owned = new OwnerArtifactCards({ served, scenario });
  adaId = served.ownerId();
});

afterEach(async () => {
  await served.stop();
});

const question = AgentQuestionFixtures.message;
const session = AgentQuestionFixtures.SESSION;
const fixtures = ArtifactMailboxFixtures;

describe('POST /api/agents/:reporterName/mailbox for a lost session', () => {
  async function lose(): Promise<string> {
    const lost = await served.needsYouItems.open({
      workspaceId: foundingWorkspaceId,
      reportedBy: served.benchPrincipal(),
      sessionId: session,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (lost === null) throw new Error('The session already has an open item');
    return lost.id;
  }

  it('resolves the lost-session item, opens a needs_input item that asks the question, and pushes it once', async () => {
    const lostId = await lose();
    const message = question();

    const response = await served.deliverAsBench([message]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: message.id }],
    });
    const open = await served.openNeedsYou();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      kind: 'needs_input',
      sessionId: session,
      asks: [{ questionId: message.id }],
    });
    expect(open[0]?.id).not.toBe(lostId);
    expect(served.questions.size()).toBe(1);
    expect(served.eventsOf('needs-you.resolved')).toMatchObject([
      { data: { id: lostId, kind: 'stopped_responding' } },
    ]);
    expect(served.openedEvents()).toHaveLength(1);
    expect(served.openedEvents()[0]).toMatchObject({
      audience: { kind: 'person', userId: adaId },
      data: {
        id: open[0]?.id,
        kind: 'needs_input',
        asks: [{ questionId: message.id }],
      },
    });
  });

  it('links a second question to the item the first opened and announces no second resolution', async () => {
    await lose();
    await served.deliverAsBench([question()]);

    await served.deliverAsBench([question()]);

    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.eventsOf('needs-you.resolved')).toHaveLength(1);
  });
});

describe('a question held for an artifact still being checked', () => {
  it('is stored but stays out of Needs you', async () => {
    const question = fixtures.question({
      artifactIds: [await scenario.pending()],
    });

    const response = await served.deliverAsBench([question]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: question.id }],
    });
    expect(served.questions.size()).toBe(1);
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.openedEvents()).toEqual([]);
  });
});

describe('a question whose artifact is rejected', () => {
  it('is closed as withdrawn, never shown, and the problems stay on the version', async () => {
    const broken = [
      fixtures.html('a', fixtures.CROSS_SITE_IMAGE),
      fixtures.html('b'),
    ];
    const artifactId = await scenario.sent(broken);
    const question = fixtures.question({ artifactIds: [artifactId] });

    const response = await served.deliverAsBench([question]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: question.id }],
    });
    expect(await served.questions.find(question.id)).toMatchObject({
      status: 'withdrawn',
      answeredIn: null,
      needsYouItemId: null,
    });
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.openedEvents()).toEqual([]);
    expect(served.eventsOf('question.closed')).toMatchObject([
      {
        data: {
          questionId: question.id,
          outcome: 'withdrawn',
          answeredIn: null,
        },
      },
    ]);
    expect(
      await served.artifactWorld.artifacts.latest({ artifactId }),
    ).toMatchObject({
      status: 'rejected',
      problems: [{ code: 'external-resource' }],
    });
  });
});

describe('a new version of an artifact on an open question', () => {
  it('updates the Needs you item in place, announcing the same item again', async () => {
    const { contents, artifactId, question, itemId } = await scenario.asked();
    const revised = fixtures.html('a', '<p>second try</p>');
    await scenario.requests.upload(revised);

    const response = await served.deliverAsBench([
      fixtures.artifact({
        artifactId,
        version: 2,
        contents: [revised, ...contents.slice(1)],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', version: 2, status: 'pending' }],
    });
    await served.renderer.drain();
    const open = await served.openNeedsYou();
    expect(open.map(({ id }) => id)).toEqual([itemId]);
    expect(open[0]?.asks?.[0]?.artifacts?.[0]).toMatchObject({
      version: 2,
      versions: 2,
    });
    expect(served.openedEvents()).toHaveLength(2);
    expect(served.openedEvents()[1]).toMatchObject({
      data: {
        id: itemId,
        asks: [
          { questionId: question.id, artifacts: [{ version: 2, versions: 2 }] },
        ],
      },
    });
  });

  it('keeps the question open and shows the last accepted version when it is rejected', async () => {
    const { contents, artifactId } = await scenario.asked();
    const broken = fixtures.html('a', fixtures.CROSS_SITE_SCRIPT);
    await scenario.requests.upload(broken);

    const response = await served.deliverAsBench([
      fixtures.artifact({
        artifactId,
        version: 2,
        contents: [broken, ...contents.slice(1)],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', version: 2, status: 'rejected' }],
    });
    const open = await served.openNeedsYou();
    expect(open).toHaveLength(1);
    expect(open[0]?.asks?.[0]?.artifacts?.[0]).toMatchObject({
      version: 1,
      versions: 1,
    });
    expect(served.openedEvents()).toHaveLength(1);
    expect(served.eventsOf('question.closed')).toEqual([]);
  });
});

describe('an artifact made for the owner without a question', () => {
  it('opens a quiet card for its owner once it is accepted', async () => {
    const artifact = await owned.artifact();

    await served.deliverAsBench([artifact]);
    await served.renderer.drain();

    expect(await owned.openItems()).toMatchObject([
      {
        kind: 'artifact_to_look_at',
        artifactId: artifact.payload.artifactId,
        title: 'Login screen',
        resolvedAt: null,
      },
    ]);
    expect(owned.eventTypes()).toEqual(['needs-you.opened']);
  });

  it('opens no card for an artifact sent with no audience', async () => {
    const artifact = await owned.artifactWithoutAudience();

    await served.deliverAsBench([artifact]);
    await served.renderer.drain();

    expect(await owned.openItems()).toEqual([]);
    expect(owned.eventTypes()).toEqual([]);
  });

  it('closes the card, and announces it, when a question later names the artifact', async () => {
    const artifact = await owned.artifact();
    await served.deliverAsBench([artifact]);
    await served.renderer.drain();

    await served.deliverAsBench([
      fixtures.question({ artifactIds: [artifact.payload.artifactId] }),
    ]);

    expect(await owned.openKinds()).toEqual(['needs_input']);
    expect(owned.eventTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });
});

describe('an artifact made for the owner in the same batch as its question', () => {
  it('never opens a card for a page still being rendered when the question links it', async () => {
    const artifact = await owned.artifact();
    const asked = fixtures.question({
      artifactIds: [artifact.payload.artifactId],
    });

    await served.deliverAsBench([artifact, asked]);
    await served.renderer.drain();

    expect(await owned.openKinds()).toEqual(['needs_input']);
    expect(owned.eventTypes()).toEqual([]);
  });

  it('opens and closes the card within the batch for an image accepted before its question links it', async () => {
    const artifact = await owned.artifact(
      [await OwnerArtifactCards.image()],
      'image',
    );
    const { artifactId } = artifact.payload;
    const asked = fixtures.question({
      artifactIds: [artifactId],
      picks: [
        { artifactId, key: 'a' },
        { artifactId, key: 'a' },
      ],
    });

    await served.deliverAsBench([artifact, asked]);
    await served.renderer.drain();

    expect(await owned.openKinds()).toEqual(['needs_input']);
    expect(owned.eventTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });
});
