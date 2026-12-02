import { describe, expect, it } from 'vitest';

import {
  ClassificationRig,
  classifiedAt,
} from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';

describe('DecidingMentionClassification raising what asks something of the person', () => {
  it('raises a mention judged at 0.7 or more, by its author, with its urgency', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.7, urgency: 4 });
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.attention.open).toMatchObject([
      {
        userId: ada.userId,
        urgency: 4,
        mention: {
          provider: 'github',
          externalId: 'IC_default',
          author: 'grace-example',
          url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
          text: 'Could @ada-example take a look at this?',
        },
      },
    ]);
  });

  it('keeps a mention judged below 0.7 out of Needs you but stores its verdict', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.69, urgency: 2 });
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.attention.open).toEqual([]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'classified',
      actionableProbability: 0.69,
      urgency: 2,
      model: 'gpt-6-luna',
      decidedAt: classifiedAt,
      override: null,
    });
  });

  it('marks a judged mention classified so it is not judged again', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.9, urgency: 3 });
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.mentions.kept[0]?.classifiedAt).toEqual(classifiedAt);
    expect(await rig.pending()).toEqual([]);
  });
});

describe('DecidingMentionClassification what it sends and meters', () => {
  it('sends the classifier the latest earlier mention on the same subject when there is one', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.9, urgency: 3 });
    await rig.collect(
      SyntheticMentions.github({
        externalId: 'IC_earlier',
        text: '@ada-example are the tests green?',
        createdAt: '2026-12-01T10:00:00.000Z',
      }),
    );
    const later = await rig.collect(
      SyntheticMentions.github({ text: '@ada-example ship it?' }),
    );

    await rig.classify(later.id);

    expect(JSON.parse(rig.classifier.inputs[0] ?? '{}')).toMatchObject({
      earlierMention: '@ada-example are the tests green?',
      text: '@ada-example ship it?',
    });
  });

  it('meters each call it makes', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.9, urgency: 3, costMicroUsd: 90 });
    const mention = await rig.collect();

    await rig.classify(mention.id);

    expect(rig.spend).toEqual([
      {
        userId: ada.userId,
        mentionId: mention.id,
        status: 'classified',
        model: 'gpt-6-luna',
        tokens: { input: 900, cachedInput: 0, output: 0, reasoning: 0 },
        costMicroUsd: 90,
        spentAt: classifiedAt,
      },
    ]);
  });
});

describe('DecidingMentionClassification when an edit changes the text', () => {
  it('judges the new words again and takes the item away when they no longer ask anything', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.9, urgency: 3 })
      .answer({ actionable: 0.1, urgency: 1 });
    const mention = await rig.collect();
    await rig.classify(mention.id);

    await rig.collect(
      SyntheticMentions.github({ text: '@ada-example never mind, thanks!' }),
    );
    expect(await rig.pending()).toEqual([mention.id]);
    await rig.classify(mention.id);

    expect(rig.attention.open).toEqual([]);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      actionableProbability: 0.1,
    });
  });
});

describe('DecidingMentionClassification overrides', () => {
  it('shows a hidden mention anyway, and the choice survives a later judgment', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.2, urgency: 2 })
      .answer({ actionable: 0.1, urgency: 1 });
    const mention = await rig.collect();
    await rig.classify(mention.id);

    const shown = await rig.review.choose({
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

describe('DecidingMentionClassification dismissing from Needs you', () => {
  it('hides the mention behind the item with the same Hide as Settings, and it stays closed when the mention is judged again', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.95, urgency: 5 })
      .answer({ actionable: 0.99, urgency: 5 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);

    const dismissed = await rig.review.dismiss({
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
        userId: '00000000-0000-4000-8000-0000000000a2',
        provider: mention.provider,
        externalId: mention.externalId,
        now: classifiedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(rig.attention.open).toHaveLength(1);
  });
});

describe('DecidingMentionClassification hiding and refusing overrides', () => {
  it('hides a shown mention and takes its item away', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.95, urgency: 5 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);

    const hidden = await rig.review.choose({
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
        userId: '00000000-0000-4000-8000-0000000000a2',
        mentionId: mention.id,
        decision: 'hide',
        now: classifiedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('DecidingMentionClassification listing what was filtered', () => {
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

    const filtered = await rig.review.filtered({ userId: ada.userId });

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
