import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  adaId,
  linusId,
  fixedNow,
  thumbnailOrigin,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveActivityWorld as World } from '#src/objectives/__tests__/support/activity/objective-activity-world.ts';
import { ObjectiveActivitySeeded } from '#src/objectives/__tests__/support/activity/objective-activity-seeded.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

ObjectiveActivitySeeded.install();

describe('GET /objectives/:id/activity artifact widths', () => {
  it('carry the widths the shown version declares, so a wide-only artifact is known', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    await World.publish(harness, {
      ticket: World.TICKET_URL,
      title: 'Wide dashboard',
      widths: ['wide'],
    });

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts.map(({ widths }) => widths)).toEqual([['wide']]);
  });
});

describe('GET /objectives/:id/activity artifact items', () => {
  it('carry the agent, newest version, open comments, thumbnail and question', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const questionId = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    const artifactId = await World.publish(harness, {
      ticket: World.TICKET_URL,
      title: 'Settings page',
      questionId,
      rendered: true,
    });
    await harness.artifactComments.post({
      id: randomUUID(),
      workspaceId: foundingWorkspaceId,
      authorUserId: adaId,
      artifactId,
      version: 1,
      variantKey: null,
      body: 'Spacing looks off',
      anchor: null,
      textAnchor: null,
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
        widths: ['compact', 'wide'],
        questionId,
        updatedAt: fixedNow.toISOString(),
      },
    ]);
  });

  it('name a subagent by its id, and have no thumbnail while nothing is rendered', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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

describe('GET /objectives/:id/activity artifacts of questions', () => {
  it('open Studio and the sheet only while their question is open', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const open = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    const answered = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    const withdrawn = await ObjectiveActivitySeeded.question(
      harness,
      World.TICKET_URL,
    );
    const held = await World.ask(harness, {
      ticket: World.TICKET_URL,
      needsYouItemId: null,
    });
    await harness.agentQuestions.answer(
      answered,
      AgentQuestionFixtures.answerMessage(answered),
      adaId,
    );
    await harness.agentQuestions.close(withdrawn, 'withdrawn', 'terminal');
    const questions = [open, answered, withdrawn, held];
    const published = new Map<string, string>();
    for (const questionId of questions) {
      published.set(
        await World.publish(harness, {
          ticket: World.TICKET_URL,
          questionId,
        }),
        questionId,
      );
    }

    const { artifacts } = await World.read(harness, World.LAUNCH);

    expect(artifacts).toHaveLength(4);
    expect(
      Object.fromEntries(
        artifacts.map(({ artifactId, questionId }) => [
          published.get(artifactId),
          questionId,
        ]),
      ),
    ).toEqual({
      [open]: open,
      [answered]: null,
      [withdrawn]: null,
      [held]: null,
    });
  });
});

describe('GET /objectives/:id/activity waiting', () => {
  it('lists the open questions about the objective’s tickets, newest first', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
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
        needsYouItemId: expect.any(String),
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

  it('leaves out a question that is answered, and one asked by another workspace’s agent', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    const answered = await World.ask(harness, { ticket: World.TICKET_URL });
    await harness.agentQuestions.answer(
      answered,
      AgentQuestionFixtures.answerMessage(answered),
      adaId,
    );
    const strangerAgent = randomUUID();
    harness.agentQuestions.knowReporter({
      principalId: strangerAgent,
      workspaceId: otherWorkspaceId,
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

describe('GET /objectives/:id/activity questions of the workspace', () => {
  it('shows a colleague the question an agent they did not pair asks', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    await World.ask(harness, { ticket: World.TICKET_URL });

    const { waiting } = await World.read(harness, World.LAUNCH, linusId);

    expect(waiting).toMatchObject([{ agent: 'Juniper' }]);
  });
});

describe('GET /objectives/:id/activity held questions', () => {
  it('leaves out a held question, which no Needs you item asks yet', async () => {
    const harness = await ObjectiveActivitySeeded.harness();
    await World.ask(harness, {
      ticket: World.TICKET_URL,
      needsYouItemId: null,
    });
    const released = await World.ask(harness, { ticket: World.TICKET_URL });

    const { waiting } = await World.read(harness, World.LAUNCH);

    expect(waiting.map(({ questionId }) => questionId)).toEqual([released]);
  });
});
