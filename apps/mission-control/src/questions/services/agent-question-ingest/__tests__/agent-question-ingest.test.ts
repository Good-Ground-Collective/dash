import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { ArtifactWorkspaceCases } from '#src/questions/services/agent-question-ingest/__tests__/support/artifact-workspace-cases.ts';

let served: QuestionsHarness;
let scenario: ArtifactScenario;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  scenario = new ArtifactScenario({ served });
});

afterEach(async () => {
  await served.stop();
});

const fixtures = ArtifactMailboxFixtures;

describe('an agent.question 1.1 whose artifacts are accepted', () => {
  it('opens its Needs you item once, with the artifacts and the variant each option picks', async () => {
    const artifactId = await scenario.sent();
    const question = fixtures.question({ artifactIds: [artifactId] });

    const response = await served.deliverAsBench([question]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: question.id }],
    });
    const [item] = await served.openNeedsYou();
    expect(item?.asks?.[0]).toMatchObject({
      questionId: question.id,
      artifacts: [
        {
          artifactId,
          title: 'Login screen',
          kind: 'html',
          widths: ['compact', 'wide'],
          version: 1,
          versions: 1,
          variants: [
            { key: 'a', label: 'Option a', thumbnails: {} },
            { key: 'b', label: 'Option b', thumbnails: {} },
          ],
        },
      ],
      questions: [
        {
          options: [
            { variant: { artifactId, key: 'a' } },
            { variant: { artifactId, key: 'b' } },
          ],
        },
      ],
    });
    expect(served.openedEvents()).toHaveLength(1);
    expect(
      await served.artifactWorld.artifacts.questionIdsOf({ artifactId }),
    ).toEqual([question.id]);
  });

  it('takes an artifact and the question that names it in one batch, whatever their order', async () => {
    const contents = fixtures.pair();
    await scenario.requests.uploadAll(contents);
    const artifact = fixtures.artifact({ contents });
    const question = fixtures.question({
      artifactIds: [artifact.payload.artifactId],
    });

    const response = await served.deliverAsBench([question, artifact]);

    expect(response.body).toMatchObject({
      results: [
        { outcome: 'created' },
        { outcome: 'created', status: 'pending' },
      ],
    });
    expect(await served.openNeedsYou()).toEqual([]);

    await served.renderer.drain();

    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.openedEvents()).toHaveLength(1);
  });
});

ArtifactWorkspaceCases.define({
  served: () => served,
  scenario: () => scenario,
});

describe('an agent.question 1.1 whose artifacts have not arrived', () => {
  it('answers a retryable 409 with the artifact and stores nothing', async () => {
    const missing = randomUUID();

    const response = await served.deliverAsBench([
      fixtures.question({ artifactIds: [missing] }),
    ]);

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({
      code: 'ARTIFACT_CONTENT_MISSING',
      hashes: [],
      artifactIds: [missing],
    });
    expect(served.questions.size()).toBe(0);
    expect(await served.openNeedsYou()).toEqual([]);
  });
});

describe('an agent.question 1.1 that can never fit its artifacts', () => {
  const malformed = { results: [{ outcome: 'invalid', reason: 'malformed' }] };

  it('is invalid when an artifact belongs to another key', async () => {
    const response = await served.deliverAsBench([
      fixtures.question({ artifactIds: [await scenario.foreign()] }),
    ]);

    expect(response.body).toMatchObject({
      results: [
        {
          outcome: 'invalid',
          reason: 'malformed',
          issues: [{ path: 'payload.artifacts.0.artifactId' }],
        },
      ],
    });
    expect(served.questions.size()).toBe(0);
  });

  it('is invalid when an artifact was made in another session', async () => {
    const question = fixtures.question({
      artifactIds: [await scenario.sent()],
    });

    const response = await served.deliverAsBench([
      { ...question, payload: { ...question.payload, sessionId: 'elsewhere' } },
    ]);

    expect(response.body).toMatchObject(malformed);
  });
});

describe('an agent.question 1.1 about an artifact an earlier question already carries', () => {
  it('is taken in, and the artifact is attached to both questions', async () => {
    const artifactId = await scenario.sent();
    const earlier = fixtures.question({ artifactIds: [artifactId] });
    const later = fixtures.question({ artifactIds: [artifactId] });
    await served.deliverAsBench([earlier]);

    const response = await served.deliverAsBench([later]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: later.id }],
    });
    expect(
      await served.artifactWorld.artifacts.questionIdsOf({ artifactId }),
    ).toEqual([earlier.id, later.id]);
  });
});

describe('an agent.question 1.1 whose options name variants', () => {
  it('is invalid when an option names a variant the artifact lacks', async () => {
    const artifactId = await scenario.sent();

    const response = await served.deliverAsBench([
      fixtures.question({
        artifactIds: [artifactId],
        picks: [
          { artifactId, key: 'a' },
          { artifactId, key: 'zzz' },
        ],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [
        {
          outcome: 'invalid',
          reason: 'malformed',
          issues: [{ path: 'payload.questions.0.options.1.variant.key' }],
        },
      ],
    });
    expect(served.questions.size()).toBe(0);
  });

  it('is invalid when an option names an artifact the question does not list', async () => {
    const artifactId = await scenario.sent();

    const response = await served.deliverAsBench([
      fixtures.question({
        artifactIds: [artifactId],
        picks: [
          { artifactId, key: 'a' },
          { artifactId: randomUUID(), key: 'b' },
        ],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
  });
});

describe('an agent.question 1.1 sent again after a failure part way', () => {
  it.each(['linkQuestion', 'forQuestion'] as const)(
    'links and releases the held question when %s failed the first time, announcing once',
    async (failing) => {
      const artifactId = await scenario.sent();
      const question = fixtures.question({ artifactIds: [artifactId] });
      vi.spyOn(served.artifactWorld.artifacts, failing).mockRejectedValueOnce(
        new Error('The database went away'),
      );

      const first = await served.deliverAsBench([question]);
      expect(first.statusCode).toBe(500);
      expect(await served.openNeedsYou()).toEqual([]);

      const again = await served.deliverAsBench([question]);

      expect(again.body).toEqual({
        results: [{ outcome: 'duplicate', questionId: question.id }],
      });
      expect(
        await served.artifactWorld.artifacts.questionIdsOf({ artifactId }),
      ).toEqual([question.id]);
      expect(await served.openNeedsYou()).toHaveLength(1);
      expect(served.openedEvents()).toHaveLength(1);
    },
  );

  it('withdraws a held question on the retry when its artifact was rejected', async () => {
    const [rejected] = fixtures.rejectedCases();
    if (rejected === undefined) {
      throw new Error('There is a rejected case');
    }
    const artifactId = await scenario.sent(rejected.contents);
    const question = fixtures.question({
      artifactIds: [artifactId],
      picks: [
        { artifactId, key: 'a' },
        { artifactId, key: 'a' },
      ],
    });
    vi.spyOn(
      served.artifactWorld.artifacts,
      'forQuestion',
    ).mockRejectedValueOnce(new Error('The database went away'));

    expect((await served.deliverAsBench([question])).statusCode).toBe(500);
    await served.deliverAsBench([question]);

    expect(served.questions.size()).toBe(1);
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.openedEvents()).toHaveLength(0);
  });

  it('leaves a question that is already open as a duplicate without announcing it again', async () => {
    const artifactId = await scenario.sent();
    const question = fixtures.question({ artifactIds: [artifactId] });
    await served.deliverAsBench([question]);

    const again = await served.deliverAsBench([question]);

    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', questionId: question.id }],
    });
    expect(served.openedEvents()).toHaveLength(1);
  });
});

describe('an agent.question 1.3', () => {
  it('keeps the epic and initiative links, `to` and `keepDecision` it was sent with', async () => {
    const message = AgentQuestionFixtures.messageWithLinksAndKeepDecision();

    const response = await served.deliverAsBench([message]);

    expect(response.statusCode).toBe(200);
    const stored = await served.questions.find(message.id);
    expect(stored?.message.payload).toMatchObject({
      to: 'owner',
      links: { epic: 'acme/widgets#978', initiative: 'acme/widgets#900' },
      questions: [{ keepDecision: true }],
    });
  });
});

describe('an agent.question 1.3 that is closed without an answer in Dash', () => {
  const message = AgentQuestionFixtures.messageWithLinksAndKeepDecision();

  beforeEach(async () => {
    await served.deliverAsBench([message]);
  });

  it('stores no decision when the agent withdraws it', async () => {
    await served.deliverAsBench([
      AgentQuestionFixtures.terminalMessage(message.id, {
        outcome: 'withdrawn',
      }),
    ]);

    expect((await served.questions.find(message.id))?.status).toBe('withdrawn');
    expect(served.missionNotes.size()).toBe(0);
  });

  it('stores no decision when the session ends and cancels it', async () => {
    await served.questions.close(message.id, 'cancelled', null);

    expect(served.missionNotes.size()).toBe(0);
  });

  it('stores no decision when an agent.answer says refused', async () => {
    const response = await served.deliverAsBench([
      AgentQuestionFixtures.terminalMessage(message.id, {
        outcome: 'refused',
        issues: [],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
    expect(served.missionNotes.size()).toBe(0);
  });

  it('stores exactly one decision when the owner answers it in Dash', async () => {
    const itemId = await served.itemOf(message.id);

    const response = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(message.id),
    });

    expect(response.statusCode).toBe(200);
    expect(served.missionNotes.size()).toBe(1);
  });
});
