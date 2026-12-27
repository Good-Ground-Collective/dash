import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import {
  DiagnosticsRig,
  orphan,
  reporter,
} from '#src/needs-you-diagnostics/services/needs-you-diagnostics-report/__tests__/support/diagnostics-rig.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const now = new Date('2026-12-04T12:00:00.000Z');

class Times {
  static ago(props: { hours?: number; days?: number }): Date {
    return new Date(
      now.getTime() -
        (props.hours ?? 0) * 3_600_000 -
        (props.days ?? 0) * 86_400_000,
    );
  }
}

const failingBuild: MajorBreakDecision = {
  repository: 'acme-widgets/storefront',
  workflow: 'ci',
  branch: 'main',
  runNumber: 41,
  runUrl: 'https://github.com/acme-widgets/storefront/actions/runs/41',
  ranAt: new Date('2026-12-04T08:00:00.000Z'),
  outcome: 'raised',
  reason: 'rule',
  rule: { repository: 'acme-*', pattern: 'ci' },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SourcedNeedsYouDiagnosticsReport with nothing considered', () => {
  it('says nothing was considered by any source, keeps the threshold and lists every retired kind with no count', async () => {
    const rig = new DiagnosticsRig();

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: foundingWorkspaceId,
      now,
    });

    expect(report).toMatchObject({
      windowDays: 7,
      mentionThreshold: 0.7,
      majorBreakRecordingStartedAt: null,
      summary: {
        agentQuestions: { considered: 0, raised: 0 },
        mentions: { considered: 0, raised: 0 },
        majorBreaks: { considered: 0, raised: 0 },
      },
      candidates: [],
    });
    expect(report.retired.map(({ kind, count }) => [kind, count])).toEqual([
      ['review_requests', 0],
      ['failing_checks', 0],
      ['lost_agents', 0],
      ['jira_due', 0],
      ['orphaned_objectives', 0],
    ]);
  });
});

describe('SourcedNeedsYouDiagnosticsReport over every source', () => {
  it('lists the candidates of every source newest decision first, and counts what each source raised', async () => {
    const rig = new DiagnosticsRig();
    vi.setSystemTime(Times.ago({ hours: 3 }));
    await rig.ask(null, 'Which database?');
    vi.setSystemTime(now);
    await rig.judge({
      externalId: 'IC_below',
      verdict: DiagnosticsRig.classified({
        probability: 0.4,
        decidedAt: Times.ago({ hours: 2 }),
      }),
    });
    await rig.judge({
      externalId: 'IC_above',
      verdict: DiagnosticsRig.classified({
        probability: 0.9,
        decidedAt: Times.ago({ hours: 1 }),
      }),
    });
    await rig.decide(failingBuild, Times.ago({ hours: 4 }));
    await rig.decide(
      {
        ...failingBuild,
        workflow: 'lint',
        outcome: 'not_raised',
        reason: 'no_rule',
        rule: null,
      },
      Times.ago({ hours: 0.5 }),
    );

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: foundingWorkspaceId,
      now,
    });

    expect(
      report.candidates.map(({ source, outcome, reason }) => [
        source,
        outcome,
        reason.code,
      ]),
    ).toEqual([
      ['major_break', 'not_raised', 'no_rule'],
      ['mention', 'raised', 'above_threshold'],
      ['mention', 'not_raised', 'below_threshold'],
      ['agent_question', 'raised', 'open'],
      ['major_break', 'raised', 'rule'],
    ]);
    expect(report.summary).toEqual({
      agentQuestions: { considered: 1, raised: 1 },
      mentions: { considered: 2, raised: 1 },
      majorBreaks: { considered: 2, raised: 1 },
    });
    expect(report.majorBreakRecordingStartedAt).toBe(
      Times.ago({ hours: 4 }).toISOString(),
    );
  });
});

describe('SourcedNeedsYouDiagnosticsReport for one person', () => {
  it('shows the decisions of the person who asked and no one else’s mentions or break decisions', async () => {
    const rig = new DiagnosticsRig();
    await rig.judge({
      externalId: 'IC_ada',
      verdict: DiagnosticsRig.classified({
        probability: 0.9,
        decidedAt: Times.ago({ hours: 1 }),
      }),
    });
    await rig.decide(failingBuild, Times.ago({ hours: 1 }));

    const other = await rig.report.report({
      userId: '00000000-0000-4000-8000-0000000000a2',
      workspaceId: foundingWorkspaceId,
      now,
    });

    expect(other.candidates).toEqual([]);
    expect(other.majorBreakRecordingStartedAt).toBeNull();
  });
});

describe('SourcedNeedsYouDiagnosticsReport for one workspace', () => {
  it('leaves out the break decisions reached through another workspace’s connections', async () => {
    const rig = new DiagnosticsRig();
    await rig.decide(failingBuild, Times.ago({ hours: 1 }));

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: '00000000-0000-4000-8000-0000000000b0',
      now,
    });

    expect(report.candidates).toEqual([]);
    expect(report.majorBreakRecordingStartedAt).toBeNull();
  });
});

describe('SourcedNeedsYouDiagnosticsReport over the window', () => {
  it('leaves out what was decided before the window, but keeps a question that is still open', async () => {
    const rig = new DiagnosticsRig();
    vi.setSystemTime(Times.ago({ days: 9 }));
    await rig.ask('stale-closed', 'Old and answered?');
    await rig.ask('stale-open', 'Old and waiting?');
    await rig.items.resolveOne({
      reportedBy: reporter,
      sessionId: 'session-1',
      agentId: 'stale-closed',
      reason: 'answered',
    });
    vi.setSystemTime(now);
    await rig.judge({
      externalId: 'IC_old',
      verdict: DiagnosticsRig.classified({
        probability: 0.9,
        decidedAt: Times.ago({ days: 8 }),
      }),
    });
    await rig.decide(failingBuild, Times.ago({ days: 8 }));

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: foundingWorkspaceId,
      now,
    });

    expect(report.candidates.map(({ subject }) => subject)).toEqual([
      'Old and waiting?',
    ]);
    expect(report.summary.mentions).toEqual({ considered: 0, raised: 0 });
  });
});

describe('SourcedNeedsYouDiagnosticsReport retired kinds', () => {
  it('counts each retired kind and says where it lives now', async () => {
    const rig = new DiagnosticsRig();
    rig.github = { reviewRequests: 4, failingOwnPullRequests: 2 };
    rig.orphans = [orphan];
    await rig.items.open({
      workspaceId: foundingWorkspaceId,
      reportedBy: reporter,
      sessionId: 'lost-1',
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: foundingWorkspaceId,
      now,
    });

    expect(
      report.retired.map(({ kind, count, link }) => [kind, count, link?.href]),
    ).toEqual([
      ['review_requests', 4, '/github'],
      ['failing_checks', 2, '/github'],
      ['lost_agents', 1, '/agents'],
      ['jira_due', 0, '/settings/integrations/jira'],
      ['orphaned_objectives', 1, '/objectives'],
    ]);
    expect(report.retired.every(({ reason }) => reason.length > 0)).toBe(true);
  });
});

describe('SourcedNeedsYouDiagnosticsReport mentions of one workspace', () => {
  it('leaves out the mentions read in another workspace', async () => {
    const rig = new DiagnosticsRig();
    await rig.judge({
      externalId: 'IC_here',
      verdict: DiagnosticsRig.classified({
        probability: 0.9,
        decidedAt: Times.ago({ hours: 1 }),
      }),
    });

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: '00000000-0000-4000-8000-0000000000b0',
      now,
    });

    expect(report.candidates).toEqual([]);
  });
});

describe.each([
  { here: 'the founding workspace', viewing: foundingWorkspaceId },
  {
    here: 'another workspace',
    viewing: 'e0000000-0000-4000-8000-0000000000ee',
  },
])('SourcedNeedsYouDiagnosticsReport read in $here', ({ viewing }) => {
  it('counts only the agent questions of that workspace', async () => {
    const rig = new DiagnosticsRig();
    const elsewhere = 'e0000000-0000-4000-8000-0000000000ee';
    for (const [workspaceId, agents] of [
      [foundingWorkspaceId, ['plan-1']],
      [elsewhere, ['plan-2', 'plan-3']],
    ] as const) {
      for (const agentId of agents) {
        await rig.items.open({
          workspaceId,
          reportedBy: reporter,
          sessionId: 'session-1',
          agentId,
          question: { text: 'Which database?' },
          kind: 'needs_input',
        });
      }
    }

    const report = await rig.report.report({
      userId: ada.userId,
      workspaceId: viewing,
      now,
    });

    const asked = viewing === foundingWorkspaceId ? 1 : 2;
    expect(report.summary.agentQuestions).toEqual({
      considered: asked,
      raised: asked,
    });
  });
});
