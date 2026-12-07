import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
  thumbnailOrigin,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveActivityWorld as World } from '#src/objectives/__tests__/support/objective-activity-world.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';

const running: ObjectivesHarness[] = [];

class Seeded {
  static async harness(): Promise<ObjectivesHarness> {
    const harness = new ObjectivesHarness();
    running.push(harness);
    await World.seed(harness);
    return harness;
  }

  /** A question of the given ticket that an artifact can be attached to. */
  static async question(
    harness: ObjectivesHarness,
    ticket: string,
  ): Promise<string> {
    const questionId = await World.ask(harness, { ticket });
    harness.artifacts.knowQuestion(questionId);
    harness.artifactTickets.knowQuestionTicket({ questionId, ticket });
    return questionId;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
  vi.useRealTimers();
});

describe('GET /objectives/:id/activity joins artifacts to tickets', () => {
  it('by a GitHub issue URL, however it is written', async () => {
    const harness = await Seeded.harness();
    const artifactId = await World.publish(harness, {
      ticket: 'http://www.github.com/ACME/app/issues/11/',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([
      { artifactId, ticket: { label: 'acme/app#11', url: World.TICKET_URL } },
    ]);
  });

  it('by a Jira browse URL', async () => {
    const harness = await Seeded.harness();
    const artifactId = await World.publish(harness, {
      ticket: 'https://ACME.atlassian.net/browse/dl-13?focusedId=7',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([
      {
        artifactId,
        ticket: { label: 'DL-13', url: World.JIRA_TICKET_URL },
      },
    ]);
  });

  it('to the epic itself', async () => {
    const harness = await Seeded.harness();
    const artifactId = await World.publish(harness, {
      ticket: 'https://github.com/acme/app/issues/10',
    });

    const { artifacts } = await World.read(harness, World.FIRST_EPIC);

    expect(artifacts.map((artifact) => artifact.artifactId)).toEqual([
      artifactId,
    ]);
  });

  it('by its question’s ticket when the artifact names none', async () => {
    const harness = await Seeded.harness();
    const questionId = await Seeded.question(harness, World.TICKET_URL);
    const artifactId = await World.publish(harness, {
      ticket: undefined,
      questionId,
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([{ artifactId, questionId }]);
  });

  it('by its own ticket before its question’s', async () => {
    const harness = await Seeded.harness();
    const questionId = await Seeded.question(harness, World.TICKET_URL);
    await World.publish(harness, { ticket: World.DOCS_TICKET_URL, questionId });

    const launch = await World.read(harness, World.LAUNCH);
    const docs = await World.read(harness, World.DOCS);

    expect(launch.artifacts).toEqual([]);
    expect(docs.artifacts).toHaveLength(1);
  });
});

describe('GET /objectives/:id/activity leaves out', () => {
  it('artifacts of other objectives’ tickets, of no ticket, and of a pull request', async () => {
    const harness = await Seeded.harness();
    await World.publish(harness, { ticket: World.DOCS_TICKET_URL });
    await World.publish(harness, { ticket: undefined });
    await World.publish(harness, { ticket: '#11' });
    await World.publish(harness, {
      ticket: 'https://github.com/acme/app/pull/11',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toEqual([]);
  });

  it('artifacts reported by accounts someone else owns', async () => {
    const harness = await Seeded.harness();
    const strangerAgent = randomUUID();
    harness.artifactTickets.knowReporter({
      principalId: strangerAgent,
      ownerUserId: graceId,
      name: 'Other agent',
    });
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      principalId: strangerAgent,
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toEqual([]);
  });

  it('an artifact that has no accepted version yet', async () => {
    const harness = await Seeded.harness();
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      title: 'Still checking',
      accepted: false,
    });
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      title: 'Accepted one',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts.map(({ title }) => title)).toEqual(['Accepted one']);
  });
});

describe('GET /objectives/:id/activity artifact items', () => {
  it('carry the agent, newest version, open comments, thumbnail and question', async () => {
    const harness = await Seeded.harness();
    const questionId = await Seeded.question(harness, World.TICKET_URL);
    const artifactId = await World.publish(harness, {
      ticket: World.TICKET_URL,
      title: 'Settings page',
      questionId,
      rendered: true,
    });
    await harness.artifactComments.post({
      id: randomUUID(),
      ownerUserId: adaId,
      artifactId,
      version: 1,
      variantKey: null,
      body: 'Spacing looks off',
      anchor: null,
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toEqual([
      {
        artifactId,
        title: 'Settings page',
        kind: 'html',
        agent: 'Juniper',
        ticket: { label: 'acme/app#11', url: World.TICKET_URL },
        version: 1,
        openComments: 1,
        thumbnailUrl: expect.stringMatching(
          `^${thumbnailOrigin}/t/[0-9a-f]{64}\\.png$`,
        ),
        variantKey: 'a',
        questionId,
        updatedAt: fixedNow.toISOString(),
      },
    ]);
  });

  it('name a subagent by its id, and have no thumbnail while nothing is rendered', async () => {
    const harness = await Seeded.harness();
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      agentId: 'a1b2c3d4',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([
      { agent: 'a1b2c3d4', thumbnailUrl: null, questionId: null },
    ]);
  });
});

describe('GET /objectives/:id/activity artifact cap', () => {
  it('lists the newest 20, newest first', async () => {
    const harness = await Seeded.harness();
    const published: string[] = [];
    for (let index = 0; index < 22; index += 1) {
      vi.setSystemTime(new Date(fixedNow.getTime() + index * 1000));
      published.push(
        await World.publish(harness, { ticket: World.TICKET_URL }),
      );
    }

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts.map(({ artifactId }) => artifactId)).toEqual(
      published.slice(2).reverse(),
    );
  });
});

describe('GET /objectives/:id/activity waiting', () => {
  it('lists the open questions about the objective’s tickets, newest first', async () => {
    const harness = await Seeded.harness();
    const older = await World.ask(harness, {
      ticket: World.TICKET_URL,
      question: 'Tabs or sections?',
      needsYouItemId: randomUUID(),
    });
    vi.setSystemTime(new Date(fixedNow.getTime() + 1000));
    const newer = await World.ask(harness, {
      ticket: World.JIRA_TICKET_URL,
      question: 'Which currency?',
      agentId: 'a1b2c3d4',
    });
    await World.ask(harness, { ticket: World.DOCS_TICKET_URL });

    const { waiting } = await World.read(harness, World.LAUNCH);

    expect(waiting).toEqual([
      {
        questionId: newer,
        needsYouItemId: null,
        question: 'Which currency?',
        agent: 'a1b2c3d4',
        ticket: { label: 'DL-13', url: World.JIRA_TICKET_URL },
      },
      {
        questionId: older,
        needsYouItemId: expect.any(String),
        question: 'Tabs or sections?',
        agent: 'Juniper',
        ticket: { label: 'acme/app#11', url: World.TICKET_URL },
      },
    ]);
  });

  it('leaves out a question that is answered, and one asked by someone else’s agent', async () => {
    const harness = await Seeded.harness();
    const answered = await World.ask(harness, { ticket: World.TICKET_URL });
    await harness.agentQuestions.answer(
      answered,
      AgentQuestionFixtures.answerMessage(answered),
      adaId,
    );
    const strangerAgent = randomUUID();
    harness.agentQuestions.knowReporter({
      principalId: strangerAgent,
      ownerUserId: graceId,
      name: 'Other agent',
    });
    await World.ask(harness, {
      ticket: World.TICKET_URL,
      principalId: strangerAgent,
    });

    const { waiting } = await World.read(harness, World.LAUNCH);

    expect(waiting).toEqual([]);
  });
});

describe('GET /objectives/:id/activity', () => {
  it('answers 404 for an id that is no objective of the person’s', async () => {
    const harness = await Seeded.harness();

    const unknown = await World.get(harness, 'PVT_nope');
    const someoneElses = await World.get(harness, World.LAUNCH, graceId);

    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(someoneElses.statusCode).toBe(404);
  });

  it('needs a signed-in person', async () => {
    const harness = await Seeded.harness();

    const response = await (
      await harness.start()
    ).inject({ url: `/objectives/${World.LAUNCH}/activity` });

    expect(response.statusCode).toBe(401);
  });

  it('is empty for an objective whose tickets nothing mentions', async () => {
    const harness = await Seeded.harness();

    expect(await World.read(harness, World.DOCS)).toEqual({
      artifacts: [],
      waiting: [],
    });
  });

  it('leaves the fixed objectives routes where they were', async () => {
    const harness = await Seeded.harness();
    const app = await harness.start();
    const headers = ObjectivesHarness.cookie(adaId);

    const answers = await Promise.all(
      [
        '/objectives/orphans',
        '/objectives/settings',
        '/objectives/status-stages',
      ].map((url) => app.inject({ url, headers })),
    );

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      200, 200, 200,
    ]);
  });
});
