import { randomUUID } from 'node:crypto';

import { agentReportsPerSessionMax } from '@good-ground-collective/agentic-communication-standards';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  AgentReportFixtures,
  reportIds,
} from '#src/agent-reports/__tests__/support/agent-report-fixtures.ts';
import {
  AgentReportsDatabase,
  benchTasks,
} from '#src/agent-reports/__tests__/support/agent-reports-database.ts';
import { InMemoryAgentReports } from '#src/agent-reports/__tests__/support/in-memory-agent-reports.ts';
import type { StoredAgentReport } from '#src/agent-reports/__tests__/support/stored-agent-report.ts';
import type { AgentReportDraft } from '#src/agent-reports/contracts/agent-report.ts';
import type { AgentReportRepository } from '#src/agent-reports/repositories/agent-reports/agent-report-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentReportsDatabase | undefined;
let memory = new InMemoryAgentReports(benchTasks);

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentReportsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_report_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

interface AgentReportRepositorySubject {
  label: string;
  skip: boolean;
  repository(): AgentReportRepository;
  reset(): Promise<void>;
  stored(): Promise<
    readonly (Omit<StoredAgentReport, 'reportedBy'> & {
      reportedBy: string | null;
    })[]
  >;
}

const postgres: AgentReportRepositorySubject = {
  label: 'postgres',
  skip: databaseUrl === null,
  repository: () => AgentReportsDatabase.required(store).reports,
  reset: () => AgentReportsDatabase.required(store).reset(),
  stored: () => AgentReportsDatabase.required(store).stored(),
};

const inMemory: AgentReportRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  reset: async () => {
    memory = new InMemoryAgentReports(benchTasks);
  },
  stored: async () => memory.all(),
};

/** The desk bench's session, as full as it may be. */
class FullSession {
  /** Files reports up to the limit, a sub-agent filing every other one, and answers the first. */
  static async in(
    repository: AgentReportRepository,
  ): Promise<AgentReportDraft> {
    const first = AgentReportFixtures.draft();
    await repository.store(first);
    for (let filed = 1; filed < agentReportsPerSessionMax; filed += 1) {
      await repository.store(
        AgentReportFixtures.draft({
          agentId: filed % 2 === 0 ? null : `sub-agent-${String(filed)}`,
        }),
      );
    }
    return first;
  }
}

for (const subject of [postgres, inMemory]) {
  describe.skipIf(subject.skip)(`${subject.label} agent reports`, () => {
    beforeEach(() => subject.reset());

    it('stores a report with what it was given', async () => {
      const draft = AgentReportFixtures.draft({
        component: 'flight-rules:execute-work',
        workaround: 'Waited.',
        suggestion: 'Cache the packages.',
        dashHooksVersion: '1.2.3',
        daemonVersion: '4.5.6',
        sandbox: 'container',
      });

      expect(await subject.repository().store(draft)).toEqual({
        kind: 'created',
      });

      const { claimedTaskId: _claimed, ...kept } = draft;
      expect(await subject.stored()).toEqual([
        expect.objectContaining({ ...kept, taskId: null }),
      ]);
    });

    it('answers the same report sent again as a duplicate', async () => {
      const draft = AgentReportFixtures.draft();
      await subject.repository().store(draft);

      expect(await subject.repository().store(draft)).toEqual({
        kind: 'duplicate',
      });
      expect(await subject.stored()).toHaveLength(1);
    });

    it('answers a report sent again as a duplicate when its session is at the limit', async () => {
      const first = await FullSession.in(subject.repository());

      expect(await subject.repository().store(first)).toEqual({
        kind: 'duplicate',
      });
      expect(await subject.stored()).toHaveLength(agentReportsPerSessionMax);
    });

    it('answers an id another workspace stored as id-in-use', async () => {
      const draft = AgentReportFixtures.draft();
      await subject.repository().store(draft);

      expect(
        await subject
          .repository()
          .store(AgentReportFixtures.elsewhereDraft({ id: draft.id })),
      ).toEqual({ kind: 'id-in-use' });
      expect(await subject.stored()).toHaveLength(1);
    });
  });

  describe.skipIf(subject.skip)(`${subject.label} agent report limits`, () => {
    beforeEach(() => subject.reset());

    it('refuses the report past the limit, sub-agents included', async () => {
      await FullSession.in(subject.repository());

      expect(
        await subject
          .repository()
          .store(AgentReportFixtures.draft({ agentId: 'another-sub-agent' })),
      ).toEqual({ kind: 'report-limit' });
      expect(await subject.stored()).toHaveLength(agentReportsPerSessionMax);
    });

    it.each([
      ['another session', { sessionId: 'another-session' }],
      ['another key', { reportedBy: reportIds.shelfBench }],
    ])('leaves %s unaffected by a full session', async (_label, changes) => {
      await FullSession.in(subject.repository());

      expect(
        await subject.repository().store(AgentReportFixtures.draft(changes)),
      ).toEqual({ kind: 'created' });
    });

    it('stores exactly the limit of reports sent at the same time', async () => {
      const results = await Promise.all(
        Array.from({ length: agentReportsPerSessionMax + 10 }, () =>
          subject.repository().store(AgentReportFixtures.draft()),
        ),
      );

      expect(results.filter(({ kind }) => kind === 'created')).toHaveLength(
        agentReportsPerSessionMax,
      );
      expect(
        results.filter(({ kind }) => kind === 'report-limit'),
      ).toHaveLength(10);
      expect(await subject.stored()).toHaveLength(agentReportsPerSessionMax);
    });
  });

  describe.skipIf(subject.skip)(`${subject.label} agent report tasks`, () => {
    beforeEach(() => subject.reset());

    it('links the task the sender’s bench ran', async () => {
      await subject
        .repository()
        .store(
          AgentReportFixtures.draft({ claimedTaskId: reportIds.deskTask }),
        );

      expect(await subject.stored()).toEqual([
        expect.objectContaining({ taskId: reportIds.deskTask }),
      ]);
    });

    it.each([
      ['another bench', reportIds.shelfTask],
      ['another workspace', reportIds.elsewhereTask],
      ['no task', randomUUID()],
      ['an id that is not a UUID', 'task-7'],
    ])(
      'stores the report without a task when the claim names %s',
      async (_label, claimedTaskId) => {
        const result = await subject
          .repository()
          .store(AgentReportFixtures.draft({ claimedTaskId }));

        expect(result).toEqual({ kind: 'created' });
        expect(await subject.stored()).toEqual([
          expect.objectContaining({ taskId: null }),
        ]);
      },
    );
  });
}
