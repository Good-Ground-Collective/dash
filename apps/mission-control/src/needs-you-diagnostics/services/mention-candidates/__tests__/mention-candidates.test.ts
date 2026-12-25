import { describe, expect, it } from 'vitest';

import { ClassificationRig } from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { NewMentionVerdict } from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import { MentionCandidates } from '#src/needs-you-diagnostics/services/mention-candidates/mention-candidates.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const decidedAt = new Date('2026-12-02T10:00:00.000Z');
const overriddenAt = new Date('2026-12-04T10:00:00.000Z');

class Judged {
  static async candidate(props: {
    verdict: NewMentionVerdict;
    override?: 'show' | 'hide';
  }) {
    const rig = new ClassificationRig();
    const stored = await rig.collect(SyntheticMentions.github());
    await rig.verdicts.settle({
      mentionId: stored.id,
      verdict: props.verdict,
    });
    if (props.override !== undefined) {
      await rig.verdicts.override({
        workspaceId: foundingWorkspaceId,
        userId: ada.userId,
        mentionId: stored.id,
        override: props.override,
        at: overriddenAt,
      });
    }
    const [candidate] = MentionCandidates.of(
      await rig.verdicts.recent({
        workspaceId: foundingWorkspaceId,
        userId: ada.userId,
        limit: 10,
      }),
    );
    if (candidate === undefined) throw new TypeError('No candidate');
    return candidate;
  }

  static classified(actionableProbability: number): NewMentionVerdict {
    return {
      outcome: 'classified',
      actionableProbability,
      urgencyScore: 2,
      urgency: 2,
      urgencyProbabilities: null,
      model: 'gpt-6-luna',
      decidedAt,
    };
  }
}

describe('MentionCandidates', () => {
  it('shows the probability and the threshold for a mention at or above it, which is raised', async () => {
    const candidate = await Judged.candidate({
      verdict: Judged.classified(0.7),
    });

    expect(candidate).toMatchObject({
      source: 'mention',
      outcome: 'raised',
      decidedAt: decidedAt.toISOString(),
      subject: 'acme-widgets/storefront#3 Fix the cart',
      reason: {
        code: 'above_threshold',
        text: 'Judged 70% likely to need you, at or above the 70% threshold',
      },
      mention: {
        provider: 'github',
        probability: 0.7,
        threshold: 0.7,
        fallbackReason: null,
        override: null,
      },
      settingsHref: '/settings/filtered-mentions',
    });
  });

  it('shows the probability and the threshold for a mention below it, which is not raised', async () => {
    const candidate = await Judged.candidate({
      verdict: Judged.classified(0.64),
    });

    expect(candidate).toMatchObject({
      outcome: 'not_raised',
      reason: {
        code: 'below_threshold',
        text: 'Judged 64% likely to need you, below the 70% threshold',
      },
      mention: { probability: 0.64, threshold: 0.7 },
    });
  });
});

describe('MentionCandidates rounding', () => {
  it('shows 0.699 as below the 70% threshold without showing 70%', async () => {
    const candidate = await Judged.candidate({
      verdict: Judged.classified(0.699),
    });

    expect(candidate.reason).toEqual({
      code: 'below_threshold',
      text: 'Judged 69% likely to need you, below the 70% threshold',
    });
  });
});

describe('MentionCandidates without a judgment', () => {
  it.each([
    ['not_configured', 'Dash has no OpenAI key to judge mentions with'],
    ['budget_reached', 'the month’s budget for judging mentions was used up'],
    [
      'failed',
      'the call to judge it failed; Dash retries a few times before giving up',
    ],
  ] as const)(
    'raises a mention that was not judged because of %s, and says why',
    async (fallbackReason, because) => {
      const candidate = await Judged.candidate({
        verdict: { outcome: 'unclassified', fallbackReason, decidedAt },
      });

      expect(candidate).toMatchObject({
        outcome: 'raised',
        reason: {
          code: `unjudged_${fallbackReason}`,
          text: `Raised without a judgment: ${because}`,
        },
        mention: { probability: null, fallbackReason },
      });
    },
  );
});

describe('MentionCandidates overruled by the person', () => {
  it('dates an overruled mention at the person’s override, not the judgment', async () => {
    const candidate = await Judged.candidate({
      verdict: Judged.classified(0.2),
      override: 'show',
    });

    expect(candidate.decidedAt).toBe(overriddenAt.toISOString());
    expect(candidate.decidedAt).not.toBe(decidedAt.toISOString());
  });

  it('names the person’s choice as the reason when they overruled the classifier', async () => {
    const shown = await Judged.candidate({
      verdict: Judged.classified(0.2),
      override: 'show',
    });
    const hidden = await Judged.candidate({
      verdict: Judged.classified(0.95),
      override: 'hide',
    });

    expect(shown).toMatchObject({
      outcome: 'raised',
      reason: { code: 'override_show', text: 'You chose Show anyway' },
      mention: { override: 'show', probability: 0.2 },
    });
    expect(hidden).toMatchObject({
      outcome: 'not_raised',
      reason: { code: 'override_hide', text: 'You chose Hide' },
      mention: { override: 'hide', probability: 0.95 },
    });
  });
});
