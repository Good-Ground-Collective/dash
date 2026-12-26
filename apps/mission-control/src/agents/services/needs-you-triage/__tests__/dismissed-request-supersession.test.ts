import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionId } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { reporterOwnerId } from '#src/agents/__tests__/support/reporter-owners.ts';
import {
  heardAt,
  reportedBy,
} from '#src/agents/__tests__/support/watchdog-scenario.ts';
import { ReasonRig } from '#src/agents/services/needs-you-triage/__tests__/support/reason-rig.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ArtifactMailboxWorld } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-world.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(heardAt);
});
afterEach(() => vi.useRealTimers());

describe('Needs you triage after a request was dismissed', () => {
  it('lists a different question that follows with no heartbeat between, and announces it', async () => {
    const rig = await ReasonRig.open();
    const first = await rig.hearDismissed('Allow rm -rf?');

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow git push?' },
    });

    const listed = await rig.scenario.needsYouItems.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: reporterOwnerId,
    });
    expect(listed).toMatchObject([
      { question: { text: 'Allow git push?' }, resolvedAt: null },
    ]);
    expect(listed[0]?.id).not.toBe(first);
    expect(rig.reasons()).toEqual(['answered']);
  });
});

describe('Needs you triage of a repeated question', () => {
  it('reads no asked items when a repeated question heartbeat finds nothing dismissed', async () => {
    const rig = await ReasonRig.open();
    await rig.hear({
      seq: 1,
      status: 'question',
      question: { text: 'Which?' },
    });

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Which?' },
    });

    expect(rig.scenario.sessionQuestions.askedCalls).toBe(0);
    expect(rig.scenario.needsYouItems.items).toHaveLength(1);
  });

  it('keeps the request dismissed and opens nothing when a heartbeat repeats the same question', async () => {
    const rig = await ReasonRig.open();
    await rig.hearDismissed('Allow rm -rf?');

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow rm -rf?' },
    });

    expect(
      await rig.scenario.needsYouItems.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: reporterOwnerId,
      }),
    ).toEqual([]);
    expect(rig.scenario.needsYouItems.items).toHaveLength(1);
    expect(rig.reasons()).toEqual([]);
  });

  it('does not close a dismissed request that still has an open mailbox question', async () => {
    const questions = new InMemoryAgentQuestions();
    const rig = await ReasonRig.open({
      needsYouItems: new InMemoryNeedsYouItems({
        asks: { questions, ...new ArtifactMailboxWorld().lookup },
      }),
    });
    const first = await rig.hearDismissed('Allow rm -rf?');
    await questions.record(
      AgentQuestionFixtures.recording({
        principalId: reportedBy,
        sessionId,
        needsYouItemId: first,
      }),
    );

    await rig.announceHeard({
      seq: 2,
      status: 'question',
      question: { text: 'Allow git push?' },
    });

    expect(rig.scenario.needsYouItems.items).toMatchObject([
      { id: first, resolvedAt: null },
    ]);
    expect(rig.reasons()).toEqual([]);
  });
});
