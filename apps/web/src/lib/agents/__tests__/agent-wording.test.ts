import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';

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
