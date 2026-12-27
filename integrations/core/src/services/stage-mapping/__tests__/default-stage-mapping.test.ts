import { describe, expect, it } from 'vitest';

import { DefaultStageMapping } from '#src/services/stage-mapping/default-stage-mapping.ts';

const mapping = new DefaultStageMapping();

describe('DefaultStageMapping', () => {
  it.each([
    ['Backlog', 'new', 'todo'],
    ['Selected', 'new', 'todo'],
    ['In Progress', 'indeterminate', 'doing'],
    ['Building', 'indeterminate', 'doing'],
    ['Shipped', 'done', 'done'],
  ] as const)(
    'maps the %s status in category %s to %s',
    (name, category, stage) => {
      expect(mapping.stageOf({ name, category })).toBe(stage);
    },
  );

  it.each([
    "Won't Do",
    'Won’t Fix',
    'Wont do',
    'Cancelled',
    'Canceled',
    'Duplicate',
    'Not planned',
  ])('maps %s to Won’t do in any category', (name) => {
    for (const category of ['new', 'indeterminate', 'done', null] as const) {
      expect(mapping.stageOf({ name, category })).toBe('wont_do');
    }
  });
});

describe('DefaultStageMapping verification names', () => {
  it.each([
    'QA',
    'In QA',
    'Ready for qa',
    'QA review',
    'Verification',
    'Verified in staging',
    'Testing',
    'Ready for release',
  ])(
    'maps %s to Verification while the tracker still counts it as open work',
    (name) => {
      for (const category of ['new', 'indeterminate', null] as const) {
        expect(mapping.stageOf({ name, category })).toBe('verification');
      }
    },
  );
});

describe('DefaultStageMapping review names', () => {
  it.each(['In Review', 'Code review'])(
    'maps %s to Review while the tracker still counts it as open work',
    (name) => {
      for (const category of ['new', 'indeterminate', null] as const) {
        expect(mapping.stageOf({ name, category })).toBe('review');
      }
    },
  );

  it.each(['Squad triage', 'Contest', 'Attestation'])(
    'does not take the letters inside “%s” for Verification',
    (name) => {
      expect(mapping.stageOf({ name, category: 'new' })).toBe('todo');
    },
  );

  it('leaves a status the tracker counts as finished Done even when its name says review', () => {
    expect(mapping.stageOf({ name: 'QA passed', category: 'done' })).toBe(
      'done',
    );
  });

  it.each([
    ['Todo', 'todo'],
    ['Backlog', 'todo'],
    ['Open', 'todo'],
    ['In progress', 'doing'],
    ['In Progress', 'doing'],
    ['Doing', 'doing'],
    ['Started', 'doing'],
    ['Active', 'doing'],
    ['In Development', 'doing'],
    ['Not started', 'todo'],
    ['Inactive', 'todo'],
    ['In review', 'review'],
    ['Ready for QA', 'verification'],
    ['Done', 'done'],
    ['Closed', 'done'],
  ] as const)(
    'reads the Project status %s by name alone as %s',
    (name, stage) => {
      expect(mapping.stageOf({ name, category: null })).toBe(stage);
    },
  );
});
