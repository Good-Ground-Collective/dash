import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const { activity } = SampleAgentSessions;

describe('AgentWording', () => {
  it('names where an agent works: repository and branch, else directory, else machine', () => {
    expect(
      AgentWording.where(
        activity({ workspace: { repository: 'dash', branch: 'main' } }),
      ),
    ).toBe('dash · main');
    expect(
      AgentWording.where(activity({ workspace: { repository: 'dash' } })),
    ).toBe('dash');
    expect(
      AgentWording.where(
        activity({ workspace: { directory: '/work/dash' }, machine: 'm' }),
      ),
    ).toBe('/work/dash');
    expect(AgentWording.where(activity({ machine: 'studio-mini' }))).toBe(
      'studio-mini',
    );
    expect(AgentWording.where(activity())).toBeNull();
    expect(AgentWording.where(null)).toBeNull();
  });

  it('names each harness Dash knows and shows any other as it reports itself', () => {
    expect(AgentWording.harnessLabel('claude-code')).toBe('Claude Code');
    expect(AgentWording.harnessLabel('codex')).toBe('Codex');
    expect(AgentWording.harnessLabel('example-harness.cli')).toBe(
      'example-harness.cli',
    );
  });

  it('flags only agents that went silent', () => {
    expect(AgentWording.livenessPill('live')).toBeNull();
    expect(AgentWording.livenessPill('stale')).toBe('Stale');
    expect(AgentWording.livenessPill('lost')).toBe('Lost');
    expect(AgentWording.livenessTone('stale')).toBe('warn');
    expect(AgentWording.livenessTone('lost')).toBe('bad');
  });

  it('words statuses for pills and for counts', () => {
    expect(AgentWording.statusLabel('complete')).toBe('done');
    expect(AgentWording.statusPill('complete')).toBe('Done');
    expect(AgentWording.statusPill('question')).toBe('Asking');
    expect(AgentWording.statusTone('failed')).toBe('bad');
  });

  it('shows what failed with its kind', () => {
    expect(
      AgentWording.errorText(
        activity({ error: { kind: 'tool', message: 'exit 1' } }),
      ),
    ).toBe('tool: exit 1');
    expect(AgentWording.errorText(activity())).toBeNull();
  });
});

describe('AgentWording silence hint', () => {
  it('words the silence hint by how long the status is given', () => {
    expect(AgentWording.livenessHint('live', 'working')).toBeNull();
    expect(AgentWording.livenessHint('stale', 'working')).toBe(
      'Working, but silent for over 10 minutes',
    );
    expect(AgentWording.livenessHint('lost', 'working')).toBe(
      'Working, but silent for over 30 minutes',
    );
    expect(AgentWording.livenessHint('stale', 'waiting')).toBe(
      'Waiting, but silent for over 30 minutes',
    );
    expect(AgentWording.livenessHint('lost', 'waiting')).toBe(
      'Waiting, but silent for over 2 hours',
    );
  });
});

describe('AgentWording.stateChip', () => {
  it.each([
    ['working', 'live', 'Working', null],
    ['question', 'live', 'Asking', null],
    ['waiting', 'live', 'Waiting', null],
    ['working', 'stale', 'Stale', 'last seen working'],
    ['question', 'stale', 'Stale', 'last seen asking'],
    ['waiting', 'stale', 'Stale', 'last seen waiting'],
    ['working', 'lost', 'Lost', 'last seen working'],
    ['question', 'lost', 'Lost', 'last seen asking'],
    ['waiting', 'lost', 'Lost', 'last seen waiting'],
  ] as const)(
    'shows one chip for %s and %s: %s',
    (status, liveness, label, note) => {
      const chip = AgentWording.stateChip(status, liveness);
      expect(chip.label).toBe(label);
      expect(chip.note).toBe(note);
    },
  );

  it('shows a silent subagents-only session as just Lost', () => {
    expect(AgentWording.stateChip(null, 'lost')).toMatchObject({
      label: 'Lost',
      tone: 'bad',
      note: null,
    });
    expect(AgentWording.stateChip(null, 'live').label).toBe('Subagents only');
  });
});

describe('AgentWording for a session waiting on a question', () => {
  const openedAt = new Date('2026-11-27T11:56:00.000Z');
  const now = new Date('2026-11-27T12:00:00.000Z');
  const ask = SampleNeedsYouItems.question({
    id: 'b0000000-0000-4000-8000-000000000001',
    openedAt: openedAt.toISOString(),
  }).ask;

  it('puts the first question after “Asks:”', () => {
    expect(AgentWording.asking(ask)).toBe('Asks: Which layout?');
  });

  it('counts the questions and says how long ago they were asked', () => {
    const [question] = ask.questions;
    if (question === undefined) throw new Error('the sample asks a question');

    expect(AgentWording.askedLine({ ask, openedAt, now })).toBe(
      '1 question · asked 4m ago',
    );
    expect(
      AgentWording.askedLine({
        ask: { ...ask, questions: [question, question] },
        openedAt,
        now,
      }),
    ).toBe('2 questions · asked 4m ago');
  });

  it('says an orchestrator is still working, with its subagents when it has them', () => {
    expect(AgentWording.stillWorking(0)).toBe('Still working');
    expect(AgentWording.stillWorking(1)).toBe('Still working · 1 subagent');
    expect(AgentWording.stillWorking(2)).toBe('Still working · 2 subagents');
  });
});
