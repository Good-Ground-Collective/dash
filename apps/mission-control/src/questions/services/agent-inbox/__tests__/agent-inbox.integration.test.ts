import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { agentInboxSchema } from '#src/questions/contracts/agent-inbox.ts';
import { InboxWorld } from '#src/questions/__tests__/support/inbox/inbox-world.ts';

let world: InboxWorld;

beforeEach(async () => {
  world = await InboxWorld.start();
});

afterEach(async () => {
  await world.stop();
});

describe('GET /api/agents/:reporterName/inbox order and size', () => {
  it('lists answers, verdicts and comments oldest first', async () => {
    const questionId = await world.answered();
    world.later();
    const artifactId = await world.scenario.sent();
    world.later();
    const comment = await world.arranged.comment({ artifactId });
    const secondQuestionId = await world.answered();

    const items = await world.inbox.items();

    expect(items.map(({ fileName }) => fileName)).toEqual([
      `${questionId}.answer.json`,
      `${artifactId}.v1.status.json`,
      `${comment.id}.comment.json`,
      `${secondQuestionId}.answer.json`,
    ]);
  });

  it('returns the oldest 100 of more than 100 waiting items', async () => {
    const artifactId = await world.scenario.sent();
    const comments = [];
    for (let count = 0; count < 101; count += 1) {
      world.later();
      comments.push(await world.arranged.comment({ artifactId }));
    }

    const items = await world.inbox.items();

    expect(items).toHaveLength(100);
    expect(items.at(0)?.fileName).toBe(`${artifactId}.v1.status.json`);
    expect(items.at(-1)?.fileName).toBe(`${comments[98]?.id}.comment.json`);
  });
});

describe('GET /api/agents/:reporterName/inbox rejected versions', () => {
  it('carries the first 20 of more than 20 stored problems and still answers 200', async () => {
    const problems = Array.from({ length: 25 }, (_, index) => ({
      code: 'hash-mismatch',
      message: `Problem ${index}`,
    }));
    await world.arranged.settled({
      principalId: world.served.benchPrincipal(),
      problems,
    });

    const response = await world.inbox.fetch({
      authorization: world.served.benchKey(),
    });
    const [item] = agentInboxSchema.parse(response.body).items;

    expect(response.statusCode).toBe(200);
    expect(item?.envelope.kind).toBe('artifact.status');
    expect(
      item?.envelope.kind === 'artifact.status'
        ? item.envelope.payload.problems
        : [],
    ).toEqual(problems.slice(0, 20));
  });
});

describe('GET /api/agents/:reporterName/inbox principals', () => {
  it('hands each key only what its own principal reported', async () => {
    const mine = await world.scenario.sent();
    world.later();
    const myComment = await world.arranged.comment({ artifactId: mine });
    const theirs = await world.arranged.acceptedFor({
      principalId: world.grace.principalId,
      userId: world.grace.userId,
    });
    world.later();
    const theirComment = await world.arranged.comment({
      artifactId: theirs.artifactId,
      authorUserId: world.grace.userId,
    });

    const forAda = await world.inbox.items();
    const forGrace = await world.inbox.items(world.grace.key);

    expect(forAda.map(({ fileName }) => fileName)).toEqual([
      `${mine}.v1.status.json`,
      `${myComment.id}.comment.json`,
    ]);
    expect(forGrace.map(({ fileName }) => fileName)).toEqual([
      `${theirs.artifactId}.v1.status.json`,
      `${theirComment.id}.comment.json`,
    ]);
  });
});

describe('POST /api/agents/:reporterName/inbox/ack delivery', () => {
  it('delivers an answer, a verdict and a comment by the ids they carry', async () => {
    const questionId = await world.answered();
    world.later();
    const artifactId = await world.scenario.sent();
    world.later();
    const comment = await world.arranged.comment({ artifactId });
    const items = await world.inbox.items();
    const statusId =
      items.find(({ envelope }) => envelope.kind === 'artifact.status')
        ?.envelope.id ?? '';

    const ack = await world.inbox.acknowledgeAsBench([
      questionId,
      statusId,
      comment.id,
    ]);

    expect(ack).toEqual({
      statusCode: 200,
      body: { delivered: [questionId, statusId, comment.id], ignoredIds: [] },
    });
    expect(await world.inbox.items()).toEqual([]);
    expect(await world.served.questions.find(questionId)).toMatchObject({
      status: 'delivered',
    });
    expect(
      await world.served.artifactWorld.comments.undelivered({
        principalId: world.served.benchPrincipal(),
        limit: 10,
      }),
    ).toEqual([]);
  });

  it('delivers only the items it names', async () => {
    const artifactId = await world.scenario.sent();
    world.later();
    const kept = await world.arranged.comment({ artifactId });
    world.later();
    const acknowledged = await world.arranged.comment({ artifactId });

    await world.inbox.acknowledgeAsBench([acknowledged.id]);

    const items = await world.inbox.items();
    expect(items.map(({ fileName }) => fileName)).toEqual([
      `${artifactId}.v1.status.json`,
      `${kept.id}.comment.json`,
    ]);
  });
});

describe('POST /api/agents/:reporterName/inbox/ack beyond the fetch window', () => {
  it('delivers the newest of 101 waiting verdicts, and ignores another principal’s', async () => {
    const settled = [];
    for (let count = 0; count < 101; count += 1) {
      world.later();
      settled.push(
        await world.arranged.settled({
          principalId: world.served.benchPrincipal(),
          problems: null,
        }),
      );
    }
    const newest = settled[100];
    const theirs = await world.arranged.acceptedFor({
      principalId: world.grace.principalId,
      userId: world.grace.userId,
    });

    const ack = await world.inbox.acknowledgeAsBench([
      newest?.statusId ?? '',
      theirs.statusId,
    ]);

    expect(ack.body).toEqual({
      delivered: [newest?.statusId],
      ignoredIds: [theirs.statusId],
    });
    const items = await world.inbox.items();
    expect(items.map(({ envelope }) => envelope.id)).not.toContain(
      newest?.statusId,
    );
    expect(
      (await world.inbox.items(world.grace.key)).map(
        ({ envelope }) => envelope.id,
      ),
    ).toEqual([theirs.statusId]);
  });
});

describe('POST /api/agents/:reporterName/inbox/ack ignored ids', () => {
  it('ignores an id acknowledged twice, unknown, or another principal’s, leaving that principal’s items waiting', async () => {
    const artifactId = await world.scenario.sent();
    world.later();
    const mine = await world.arranged.comment({ artifactId });
    const theirs = await world.arranged.acceptedFor({
      principalId: world.grace.principalId,
      userId: world.grace.userId,
    });
    world.later();
    const theirComment = await world.arranged.comment({
      artifactId: theirs.artifactId,
      authorUserId: world.grace.userId,
    });
    const unknown = randomUUID();
    await world.inbox.acknowledgeAsBench([mine.id]);

    const ack = await world.inbox.acknowledgeAsBench([
      mine.id,
      theirComment.id,
      theirs.statusId,
      unknown,
    ]);

    expect(ack.body).toEqual({
      delivered: [],
      ignoredIds: [mine.id, theirComment.id, theirs.statusId, unknown],
    });
    expect(
      (await world.inbox.items(world.grace.key)).map(
        ({ fileName }) => fileName,
      ),
    ).toEqual([
      `${theirs.artifactId}.v1.status.json`,
      `${theirComment.id}.comment.json`,
    ]);
  });

  it('ignores an open question and a version’s own id', async () => {
    const message = AgentQuestionFixtures.message();
    await world.served.deliverAsBench([message]);
    const artifactId = await world.scenario.sent();
    const [version] = await world.served.artifactWorld.artifacts.versions({
      artifactId,
    });

    const ack = await world.inbox.acknowledgeAsBench([
      message.id,
      version?.id ?? '',
    ]);

    expect(ack.body).toEqual({
      delivered: [],
      ignoredIds: [message.id, version?.id],
    });
    expect(await world.inbox.items()).toHaveLength(1);
  });
});
