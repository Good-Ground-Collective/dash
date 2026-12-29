import { describe, expect, it } from 'vitest';

import {
  ClassificationRig,
  classifiedAt,
} from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { SpendMentionBudget } from '#src/mentions/services/mention-budget/mention-budget.ts';
import { ClassifierMentionJudge } from '#src/mentions/services/mention-judge/mention-judge.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

class Times {
  /** A moment after the rig's judging time. */
  static minutesAfter(minutes: number): Date {
    return new Date(classifiedAt.getTime() + minutes * 60_000);
  }
}

describe('ClassifierMentionJudge without an OpenAI key', () => {
  it('shows the mention without a call and keeps it to be judged once a key is set', async () => {
    const rig = new ClassificationRig({ configured: false });
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.classifier.inputs).toEqual([]);
    expect(rig.spend).toEqual([]);
    expect(rig.attention.open).toMatchObject([
      { userId: ada.userId, urgency: 3 },
    ]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'unclassified',
      fallbackReason: 'not_configured',
      actionableProbability: null,
    });
    expect(await rig.pending()).toEqual([]);
  });
});

describe('ClassifierMentionJudge when the monthly budget is used up', () => {
  it('shows the mention unjudged and makes no call', async () => {
    const rig = new ClassificationRig();
    rig.budget.reached = true;
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.classifier.inputs).toEqual([]);
    expect(rig.spend).toEqual([]);
    expect(rig.attention.open).toHaveLength(1);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'unclassified',
      fallbackReason: 'budget_reached',
    });
  });

  it('judges it once the budget has room again', async () => {
    const rig = new ClassificationRig();
    rig.budget.reached = true;
    const mention = await rig.collect();
    await rig.classify(mention.id);
    rig.budget.reached = false;
    rig.classifier.answer({ actionable: 0.1, urgency: 1 });
    const later = Times.minutesAfter(30);

    expect(await rig.pending(Times.minutesAfter(29))).toEqual([]);
    expect(await rig.pending(later)).toEqual([mention.id]);
    await rig.classify(mention.id, later);

    expect(rig.attention.open).toEqual([]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'classified',
    });
  });
});

describe('ClassifierMentionJudge at one workspace’s cap', () => {
  it('still calls the model for another workspace', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.1, urgency: 1 });
    const judge = new ClassifierMentionJudge({
      mentions: rig.mentions,
      classifier: rig.classifier,
      budget: new SpendMentionBudget({
        spend: {
          spentSince: async ({ workspaceId }) =>
            workspaceId === foundingWorkspaceId ? 6_000_000 : 0,
        },
        timeZones: new FixedWorkspaceTimeZones({}),
        workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
        worstCaseMicroUsd: 100,
      }),
    });
    const elsewhere = '00000000-0000-4000-8000-0000000000b0';
    const capped = await rig.collect();
    const other = await rig.collect(SyntheticMentions.github(), elsewhere);
    const now = classifiedAt;

    const refused = await judge.judge({
      mentionId: capped.id,
      workspaceId: foundingWorkspaceId,
      now,
    });
    const judged = await judge.judge({
      mentionId: other.id,
      workspaceId: elsewhere,
      now,
    });

    expect([refused?.judgment.status, judged?.judgment.status]).toEqual([
      'unclassified',
      'classified',
    ]);
    expect(rig.classifier.inputs).toHaveLength(1);
  });
});

describe('ClassifierMentionJudge when a call fails', () => {
  it.each(['provider', 'refused', 'unreadable'] as const)(
    'shows the mention and keeps it to be tried again after a %s failure',
    async (reason) => {
      const rig = new ClassificationRig();
      rig.classifier.fail(reason);
      const mention = await rig.collect();

      await rig.classify(mention.id);

      expect(rig.attention.open).toHaveLength(1);
      expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
        outcome: 'unclassified',
        fallbackReason: 'failed',
        attempts: 1,
      });
      expect(rig.mentions.kept[0]?.classifiedAt).toBeNull();
      expect(await rig.pending(Times.minutesAfter(9))).toEqual([]);
      expect(await rig.pending(Times.minutesAfter(10))).toEqual([mention.id]);
    },
  );

  it('meters a failed call that was billed', async () => {
    const rig = new ClassificationRig();
    rig.classifier.fail('provider');
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.spend).toMatchObject([
      { status: 'failed', costMicroUsd: 0, spentAt: classifiedAt },
    ]);
  });

  it('judges it on a later try and drops the item when the answer is that it asks nothing', async () => {
    const rig = new ClassificationRig();
    rig.classifier.fail('provider').answer({ actionable: 0.05, urgency: 1 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);

    await rig.classify(mention.id);

    expect(rig.attention.open).toEqual([]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'classified',
      attempts: 0,
    });
  });

  it('never drops the mention however many tries fail', async () => {
    const rig = new ClassificationRig();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      rig.classifier.fail('provider');
    }
    const mention = await rig.collect();

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await rig.classify(mention.id);
    }

    expect(rig.attention.open).toHaveLength(1);
    expect(await rig.pending()).toEqual([]);
  });
});

describe('ClassifierMentionJudge across workspaces', () => {
  it('sends no earlier text of another workspace as context', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.1, urgency: 1 });
    await rig.collect(
      SyntheticMentions.github({
        externalId: 'earlier',
        text: '@ada-example the secret plan',
        createdAt: '2026-12-01T09:00:00.000Z',
      }),
      '00000000-0000-4000-8000-0000000000b0',
    );
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.classifier.inputs).toHaveLength(1);
    expect(rig.classifier.inputs[0]).not.toContain('secret plan');
  });
});
