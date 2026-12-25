import { describe, expect, it } from 'vitest';

import {
  ClassificationRig,
  classifiedAt,
} from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('CheckingMentionVerdictReview overrides', () => {
  it('shows a hidden mention anyway, and the choice survives a later judgment', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.2, urgency: 2 })
      .answer({ actionable: 0.1, urgency: 1 });
    const mention = await rig.collect();
    await rig.classify(mention.id);

    const shown = await rig.review.choose({
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
      mentionId: mention.id,
      decision: 'show',
      now: classifiedAt,
    });
    expect(shown).toMatchObject({ shown: true, override: 'show' });
    expect(rig.attention.open).toHaveLength(1);

    await rig.collect(SyntheticMentions.github({ text: '@ada-example ping' }));
    await rig.classify(mention.id);

    expect(rig.attention.open).toHaveLength(1);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      override: 'show',
      actionableProbability: 0.1,
    });
  });
});

describe('CheckingMentionVerdictReview dismissing from Needs you', () => {
  it('hides the mention behind the item with the same Hide as Settings, and it stays closed when the mention is judged again', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.95, urgency: 5 })
      .answer({ actionable: 0.99, urgency: 5 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);

    const dismissed = await rig.review.dismiss({
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
      provider: mention.provider,
      externalId: mention.externalId,
      now: classifiedAt,
    });

    expect(dismissed).toMatchObject({ shown: false, override: 'hide' });
    expect(rig.attention.open).toEqual([]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      override: 'hide',
      overriddenAt: classifiedAt,
    });

    await rig.collect(
      SyntheticMentions.github({ text: '@ada-example again?' }),
    );
    await rig.classify(mention.id);

    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      actionableProbability: 0.99,
      override: 'hide',
    });
    expect(rig.attention.open).toEqual([]);
  });

  it('refuses a mention the person does not hold', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.95, urgency: 5 });
    const mention = await rig.collect();
    await rig.classify(mention.id);

    await expect(
      rig.review.dismiss({
        workspaceId: foundingWorkspaceId,
        userId: '00000000-0000-4000-8000-0000000000a2',
        provider: mention.provider,
        externalId: mention.externalId,
        now: classifiedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(rig.attention.open).toHaveLength(1);
  });
});

describe('CheckingMentionVerdictReview hiding and refusing overrides', () => {
  it('hides a shown mention and takes its item away', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.95, urgency: 5 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);

    const hidden = await rig.review.choose({
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
      mentionId: mention.id,
      decision: 'hide',
      now: classifiedAt,
    });

    expect(hidden).toMatchObject({ shown: false, override: 'hide' });
    expect(rig.attention.open).toEqual([]);
  });

  it('refuses to override a mention of someone else, or one not judged yet', async () => {
    const rig = new ClassificationRig();
    const mention = await rig.collect();

    await expect(
      rig.review.choose({
        workspaceId: foundingWorkspaceId,
        userId: ada.userId,
        mentionId: mention.id,
        decision: 'hide',
        now: classifiedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    rig.classifier.answer({ actionable: 0.9, urgency: 3 });
    await rig.classify(mention.id);
    await expect(
      rig.review.choose({
        workspaceId: foundingWorkspaceId,
        userId: '00000000-0000-4000-8000-0000000000a2',
        mentionId: mention.id,
        decision: 'hide',
        now: classifiedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('CheckingMentionVerdictReview listing what was filtered', () => {
  it('lists judged mentions newest first with their verdicts, shown or not', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.9, urgency: 4 })
      .answer({ actionable: 0.3, urgency: 1 });
    const older = await rig.collect(
      SyntheticMentions.github({
        externalId: 'IC_older',
        createdAt: '2026-12-01T09:00:00.000Z',
      }),
    );
    const newer = await rig.collect(
      SyntheticMentions.github({
        externalId: 'IC_newer',
        text: '@ada-example thanks for the fix!',
      }),
    );
    await rig.classify(older.id);
    await rig.classify(newer.id);

    const filtered = await rig.review.filtered({
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
    });

    expect(filtered).toMatchObject([
      {
        id: newer.id,
        shown: false,
        excerpt: '@ada-example thanks for the fix!',
        verdict: {
          outcome: 'classified',
          actionableProbability: 0.3,
          urgency: 1,
          model: 'gpt-6-luna',
        },
      },
      { id: older.id, shown: true, verdict: { actionableProbability: 0.9 } },
    ]);
  });
});
