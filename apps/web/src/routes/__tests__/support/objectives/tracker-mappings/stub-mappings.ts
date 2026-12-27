import type {
  TrackerMapping,
  TrackerValueSource,
  WorkItemStage,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

export const githubMappingId = '0b7d6a1e-2222-4c1a-9a51-2f1f6a3c0001';
export const jiraMappingId = '0b7d6a1e-2222-4c1a-9a51-2f1f6a3c0002';

const stages: WorkItemStage[] = [
  'todo',
  'doing',
  'review',
  'verification',
  'done',
  'wont_do',
];

/** The mappings `TrackerMappingsStub` starts with: acme-labs on GitHub and the NBND Jira space. */
export class StubMappings {
  static github(): TrackerMapping {
    return {
      id: githubMappingId,
      provider: 'github',
      scopeKey: 'github:acme-labs',
      title: 'acme-labs',
      site: null,
      stages: StubMappings.rows(null, {
        doing: ['label', ['status:in-progress']],
      }),
      values: [
        ...StubMappings.seen('label', {
          'status:in-progress': 3,
          'status:in-review': 2,
          'status:verification': 1,
        }),
        ...StubMappings.seen('project_status', {
          'In Progress': 4,
          'In Review': 2,
          QA: 1,
        }),
      ],
    };
  }

  static jira(): TrackerMapping {
    return {
      id: jiraMappingId,
      provider: 'jira',
      scopeKey: 'jira:acme.atlassian.net/NBND',
      title: 'NBND',
      site: 'acme.atlassian.net',
      stages: StubMappings.rows('status', {
        todo: ['status', ['To Do']],
        done: ['status', ['Done']],
      }),
      values: StubMappings.seen('status', {
        'To Do': 6,
        'In Progress': 3,
        'Code Review': 2,
        'Ready for QA': 1,
        Done: 9,
      }),
    };
  }

  private static rows(
    emptySource: TrackerValueSource | null,
    held: Partial<Record<WorkItemStage, [TrackerValueSource, string[]]>>,
  ): TrackerMapping['stages'] {
    return stages.map((stage) => {
      const [source, values] = held[stage] ?? [emptySource, []];
      return { stage, source, values };
    });
  }

  private static seen(
    source: TrackerValueSource,
    counts: Record<string, number>,
  ): TrackerMapping['values'] {
    return Object.entries(counts).map(([value, ticketCount]) => ({
      source,
      value,
      ticketCount,
    }));
  }
}
