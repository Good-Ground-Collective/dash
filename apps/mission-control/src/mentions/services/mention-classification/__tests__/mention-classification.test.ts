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

  it('raises nothing for a person who has left the workspace, and keeps the mention', async () => {
    const rig = new ClassificationRig();
    rig.classifier.answer({ actionable: 0.9, urgency: 3 });
    const mention = await rig.collect();
    rig.members.leave({
      userId: ada.userId,
      workspaceId: foundingWorkspaceId,
    });

    await rig.classify(mention.id);

    expect(rig.attention.open).toEqual([]);
    expect(rig.mentions.kept).toHaveLength(1);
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
        workspaceId: foundingWorkspaceId,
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

describe('DecidingMentionClassification of a mention judged while its person was away', () => {
  const away = { userId: ada.userId, workspaceId: foundingWorkspaceId };

  it('keeps it to judge again, and raises it once they are back', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.9, urgency: 3 })
      .answer({ actionable: 0.9, urgency: 3 });
    const mention = await rig.collect();

    rig.members.leave(away);
    await rig.classify(mention.id);
    await expect(rig.pending()).resolves.toEqual([]);
    expect(rig.attention.open).toEqual([]);
    expect(rig.spend).toHaveLength(1);
    expect(rig.verdicts.kept.has(mention.id)).toBe(true);
    rig.members.rejoin(away);

    await expect(rig.pending()).resolves.toEqual([mention.id]);
    await rig.classify(mention.id);
    expect(rig.attention.open).toMatchObject([{ userId: ada.userId }]);
    await expect(rig.pending()).resolves.toEqual([]);
  });

  it('closes an earlier open item once they are back and it no longer asks anything', async () => {
    const rig = new ClassificationRig();
    rig.classifier
      .answer({ actionable: 0.9, urgency: 3 })
      .answer({ actionable: 0.1, urgency: 1 })
      .answer({ actionable: 0.1, urgency: 1 });
    const mention = await rig.collect();
    await rig.classify(mention.id);
    await rig.collect(
      SyntheticMentions.github({ text: 'Never mind, all done' }),
    );

    rig.members.leave(away);
    await rig.classify(mention.id);
    expect(rig.attention.open).toHaveLength(1);
    rig.members.rejoin(away);
    await rig.classify((await rig.pending())[0] ?? '');

    expect(rig.attention.open).toEqual([]);
  });
});
