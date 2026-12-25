import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
  linusId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveActivityWorld as World } from '#src/objectives/__tests__/support/activity/objective-activity-world.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { ObjectiveActivitySeeded } from '#src/objectives/__tests__/support/activity/objective-activity-seeded.ts';

ObjectiveActivitySeeded.install();

describe('GET /objectives/:id/activity joins artifacts to tickets', () => {
  it('by a GitHub issue URL, however it is written', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const artifactId = await World.publish(harness, {
      ticket: 'http://www.github.com/ACME/app/issues/11/',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([
      { artifactId, ticket: { label: 'acme/app#11', url: World.TICKET_URL } },
    ]);
  });

  it('by a Jira browse URL', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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
    const harness = await ObjectiveActivitySeeded.harness();
    const artifactId = await World.publish(harness, {
      ticket: 'https://github.com/acme/app/issues/10',
    });

    const { artifacts } = await World.read(harness, World.FIRST_EPIC);

    expect(artifacts.map((artifact) => artifact.artifactId)).toEqual([
      artifactId,
    ]);
  });

  it('by its question’s ticket when the artifact names none', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const questionId = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    const artifactId = await World.publish(harness, {
      ticket: undefined,
      questionId,
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toMatchObject([{ artifactId, questionId }]);
  });

  it('by its own ticket before its question’s', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const questionId = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    await World.publish(harness, { ticket: World.DOCS_TICKET_URL, questionId });

    const launch = await World.read(harness, World.LAUNCH);
    const docs = await World.read(harness, World.DOCS);

    expect(launch.artifacts).toEqual([]);
    expect(docs.artifacts).toHaveLength(1);
  });
});

describe('GET /objectives/:id/activity leaves out', () => {
  it('artifacts of other objectives’ tickets, of no ticket, and of a pull request', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    await World.publish(harness, { ticket: World.DOCS_TICKET_URL });
    await World.publish(harness, { ticket: undefined });
    await World.publish(harness, { ticket: '#11' });
    await World.publish(harness, {
      ticket: 'https://github.com/acme/app/pull/11',
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toEqual([]);
  });

  it('artifacts of another workspace', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const strangerAgent = randomUUID();
    harness.artifactTickets.knowReporter({
      principalId: strangerAgent,
      name: 'Other agent',
    });
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      principalId: strangerAgent,
      workspaceId: randomUUID(),
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toEqual([]);
  });

  it('an artifact that has no accepted version yet', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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

describe('GET /objectives/:id/activity artifact cap', () => {
  it('lists the newest 20, newest first', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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

describe('GET /objectives/:id/activity', () => {
  it('shows a second member the artifact of a colleague’s agent, and none of the questions it waits on', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const questionId = await World.ask(harness, { ticket: World.TICKET_URL });
    const artifactId = await World.publish(harness, {
      ticket: World.TICKET_URL,
      questionId,
    });

    const report = await World.read(harness, World.LAUNCH, linusId);

    expect(report.artifacts.map((artifact) => artifact.artifactId)).toEqual([
      artifactId,
    ]);
    expect(report.waiting).toEqual([]);
  });

  it('answers 404 for an id that is no objective of the person’s', async () => {
    const harness = await ObjectiveActivitySeeded.harness();

    const unknown = await World.get(harness, 'PVT_nope');
    const someoneElses = await World.get(harness, World.LAUNCH, graceId);

    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(someoneElses.statusCode).toBe(404);
  });

  it('needs a signed-in person', async () => {
    const harness = await ObjectiveActivitySeeded.harness();

    const response = await (
      await harness.start()
    ).inject({ url: `/objectives/${World.LAUNCH}/activity` });

    expect(response.statusCode).toBe(401);
  });

  it('is empty for an objective whose tickets nothing mentions', async () => {
    const harness = await ObjectiveActivitySeeded.harness();

    expect(await World.read(harness, World.DOCS)).toEqual({
      artifacts: [],
      waiting: [],
    });
  });

  it('leaves the fixed objectives routes where they were', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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
