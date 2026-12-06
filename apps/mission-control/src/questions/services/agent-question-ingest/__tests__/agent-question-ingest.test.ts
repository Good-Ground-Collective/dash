import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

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
      await served.artifactWorld.artifacts.find({ artifactId }),
    ).toMatchObject({ questionId: question.id });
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
        { outcome: 'created', status: 'accepted' },
      ],
    });
    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.openedEvents()).toHaveLength(1);
  });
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

  it('is invalid when an artifact is already tied to another question', async () => {
    const artifactIds = [await scenario.sent()];
    await served.deliverAsBench([fixtures.question({ artifactIds })]);

    const response = await served.deliverAsBench([
      fixtures.question({ artifactIds }),
    ]);

    expect(response.body).toMatchObject(malformed);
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
