import { describe, expect, it } from 'vitest';
import type {
  AgentQuestionCandidate,
  MentionCandidate,
} from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
import { DiagnosticsFixtures } from '#lib/api/needs-you-diagnostics/__tests__/support/diagnostics-fixtures.ts';
import { DiagnosticsWording } from '#lib/needs-you-diagnostics/diagnostics-wording.ts';

const diagnostics = DiagnosticsFixtures.parsed();

class Candidates {
  static mention(
    overrides: Partial<MentionCandidate['mention']> = {},
  ): MentionCandidate {
    const found = diagnostics.candidates.find(
      (candidate) => candidate.source === 'mention',
    );
    if (found === undefined) throw new TypeError('The fixture has no mention');
    return { ...found, mention: { ...found.mention, ...overrides } };
  }

  static question(): AgentQuestionCandidate {
    const found = diagnostics.candidates.find(
      (candidate) => candidate.source === 'agent_question',
    );
    if (found === undefined) throw new TypeError('The fixture has no question');
    return found;
  }
}

describe('DiagnosticsWording the summary', () => {
  it('keeps nothing considered apart from some considered and none raised', () => {
    expect(
      DiagnosticsWording.summaryReadout({ considered: 0, raised: 0 }),
    ).toBe('Nothing considered');
    expect(
      DiagnosticsWording.summaryReadout({ considered: 4, raised: 0 }),
    ).toBe('4 considered, 0 raised');
  });

  it('says when major break recording started, or that it started with this release', () => {
    expect(DiagnosticsWording.recordingNotice(null)).toBe(
      'Recording started with this release; earlier decisions aren’t shown.',
    );
    expect(
      DiagnosticsWording.recordingNotice(new Date('2026-12-02T09:00:00.000Z')),
    ).toMatch(/^Major break decisions have been recorded since Dec 2/u);
  });

  it('says nothing was considered across the window when there are no candidates', () => {
    expect(DiagnosticsWording.emptyNotice(diagnostics)).toContain(
      'Nothing was considered in the last 7 days',
    );
  });
});

describe('DiagnosticsWording a candidate', () => {
  it('labels the source and outcome', () => {
    expect(DiagnosticsWording.sourceLabel(Candidates.mention())).toBe(
      'Mention',
    );
    expect(DiagnosticsWording.outcomeLabel(Candidates.mention())).toBe(
      'Not raised',
    );
    expect(DiagnosticsWording.sourceLabel(Candidates.question())).toBe(
      'Agent question',
    );
    expect(DiagnosticsWording.outcomeLabel(Candidates.question())).toBe(
      'Raised',
    );
  });

  it('shows a mention’s probability against the threshold', () => {
    expect(DiagnosticsWording.mentionDetail(Candidates.mention())).toBe(
      'Probability 64% · threshold 70%',
    );
  });

  it('never shows a probability below the threshold as equal to it', () => {
    const detail = DiagnosticsWording.mentionDetail(
      Candidates.mention({ probability: 0.699 }),
    );

    expect(detail).toBe('Probability 69% · threshold 70%');
  });

  it('does not promise a retry after a failed call', () => {
    const detail = DiagnosticsWording.mentionDetail(
      Candidates.mention({ probability: null, fallbackReason: 'failed' }),
    );

    expect(detail).toBe(
      'Not judged: the model call failed; Dash retries a few times before giving up',
    );
    expect(detail).not.toContain('will try again');
  });

  it('shows why a mention was not judged, and the person’s choice', () => {
    expect(
      DiagnosticsWording.mentionDetail(
        Candidates.mention({
          probability: null,
          fallbackReason: 'budget_reached',
          override: 'hide',
        }),
      ),
    ).toBe('Not judged: the monthly budget was used up · you chose Hide');
  });

  it('links out to the provider only when the candidate has a page there', () => {
    expect(DiagnosticsWording.externalLink(Candidates.mention())).toBe(
      'Open on GitHub',
    );
    expect(DiagnosticsWording.externalLink(Candidates.question())).toBeNull();
  });
});

describe('DiagnosticsWording the retired kinds', () => {
  it('counts each kind over the window, and orphaned objectives as they stand', () => {
    const counts = diagnostics.retired.map((kind) =>
      DiagnosticsWording.retiredCount(kind, 7),
    );

    expect(counts).toEqual(['3 in 7 days', '1 now']);
  });
});
