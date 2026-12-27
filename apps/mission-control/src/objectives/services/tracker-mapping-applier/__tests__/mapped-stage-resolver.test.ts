import { describe, expect, it } from 'vitest';

import type { MappedItem } from '#src/objectives/contracts/tracker-mappings/mapped-item.ts';
import type { TrackerStageValues } from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { MappedStageResolver } from '#src/objectives/services/tracker-mapping-applier/mapped-stage-resolver.ts';

class Given {
  static item(overrides: Partial<MappedItem> = {}): MappedItem {
    return {
      state: 'open',
      stage: 'todo',
      statusName: 'Open',
      statusCategory: null,
      statusLabels: [],
      projectStatus: null,
      ...overrides,
    };
  }

  static github(rows: TrackerStageValues[] = []) {
    return new MappedStageResolver({ provider: 'github', rows });
  }

  static jira(rows: TrackerStageValues[] = []) {
    return new MappedStageResolver({ provider: 'jira', rows });
  }
}

describe('MappedStageResolver on an open GitHub issue', () => {
  it('matches label rows against its labels', () => {
    const resolver = Given.github([
      { stage: 'review', source: 'label', values: ['status:in-review'] },
    ]);

    expect(
      resolver.stageOf(
        Given.item({ statusLabels: ['bug', 'status:in-review'] }),
      ),
    ).toBe('review');
  });

  it('matches Project Status rows against its Project Status', () => {
    const resolver = Given.github([
      { stage: 'verification', source: 'project_status', values: ['UAT'] },
    ]);

    expect(resolver.stageOf(Given.item({ projectStatus: 'UAT' }))).toBe(
      'verification',
    );
  });

  it('never matches a value against a row of the other source', () => {
    const resolver = Given.github([
      { stage: 'done', source: 'label', values: ['Blocked'] },
      { stage: 'wont_do', source: 'project_status', values: ['status:x'] },
      { stage: 'review', source: 'status', values: ['Blocked'] },
    ]);

    expect(
      resolver.stageOf(
        Given.item({ projectStatus: 'Blocked', statusLabels: ['status:x'] }),
      ),
    ).toBe('todo');
  });

  it.each([
    ['todo', 'doing', 'doing'],
    ['review', 'doing', 'review'],
    ['verification', 'review', 'verification'],
    ['verification', 'done', 'done'],
    ['wont_do', 'done', 'wont_do'],
  ] as const)(
    'takes the further of %s by label and %s by Project Status',
    (label, project, furthest) => {
      const resolver = Given.github([
        { stage: label, source: 'label', values: ['status:a'] },
        { stage: project, source: 'project_status', values: ['B'] },
      ]);

      expect(
        resolver.stageOf(
          Given.item({ statusLabels: ['status:a'], projectStatus: 'B' }),
        ),
      ).toBe(furthest);
    },
  );
});

describe('MappedStageResolver on an unmatched open GitHub issue', () => {
  it('falls back to the default rule on the Project Status, whatever was stored', () => {
    const stored = Given.item({ stage: 'done', projectStatus: 'In Review' });

    expect(Given.github().stageOf(stored)).toBe('review');
  });

  it('falls back to the default rule on “Open” with no Project Status', () => {
    expect(Given.github().stageOf(Given.item({ stage: 'review' }))).toBe(
      'todo',
    );
  });
});

describe('MappedStageResolver on a closed GitHub issue', () => {
  it.each(['done', 'wont_do'] as const)('keeps it %s', (stage) => {
    const resolver = Given.github([
      { stage: 'doing', source: 'label', values: ['status:in-progress'] },
      { stage: 'review', source: 'project_status', values: ['In Review'] },
    ]);
    const closed = Given.item({
      state: 'closed',
      stage,
      statusLabels: ['status:in-progress'],
      projectStatus: 'In Review',
    });

    expect(resolver.stageOf(closed)).toBe(stage);
  });
});

describe('MappedStageResolver on a Jira item', () => {
  it('matches its status name against status rows, open or closed', () => {
    const resolver = Given.jira([
      { stage: 'verification', source: 'status', values: ['Soak'] },
    ]);

    expect(resolver.stageOf(Given.item({ statusName: 'Soak' }))).toBe(
      'verification',
    );
    expect(
      resolver.stageOf(Given.item({ statusName: 'Soak', state: 'closed' })),
    ).toBe('verification');
  });

  it.each([
    ['Blocked', 'new', 'todo'],
    ['Blocked', 'indeterminate', 'doing'],
    ['Resolved', 'done', 'done'],
    ['In Review', 'indeterminate', 'review'],
  ] as const)(
    'gives unmatched “%s” in the %s category the default stage %s, whatever was stored',
    (statusName, statusCategory, stage) => {
      const stored = Given.item({
        statusName,
        statusCategory,
        stage: 'verification',
      });

      expect(Given.jira().stageOf(stored)).toBe(stage);
    },
  );

  it('reads an unmatched item by name alone before a read stores its category', () => {
    const stored = Given.item({ statusName: 'Shipped', stage: 'doing' });

    expect(Given.jira().stageOf(stored)).toBe('done');
  });
});
