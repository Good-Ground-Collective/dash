import type {
  ObjectiveActivity,
  ObjectiveActivityArtifact,
} from '#lib/api/objective-activity/objective-activity-contracts.ts';

/** What the person's agents sent for an objective, with made-up work. */
export class SampleActivity {
  static artifact(
    overrides: Partial<ObjectiveActivityArtifact> = {},
  ): ObjectiveActivityArtifact {
    return {
      artifactId: '10000000-0000-4000-8000-000000000001',
      title: 'Settings page',
      kind: 'html',
      agent: 'juniper',
      ticket: {
        label: 'acme/app#11',
        url: 'https://github.com/acme/app/issues/11',
      },
      version: 2,
      openComments: 2,
      thumbnailUrl: null,
      variantKey: 'a',
      widths: ['compact', 'wide'],
      questionId: '20000000-0000-4000-8000-000000000001',
      updatedAt: new Date('2026-12-05T10:00:00Z'),
      ...overrides,
    };
  }

  static of(): ObjectiveActivity {
    return {
      artifacts: [
        SampleActivity.artifact(),
        SampleActivity.artifact({
          artifactId: '10000000-0000-4000-8000-000000000002',
          title: 'Empty states',
          agent: 'a1b2c3d4',
          version: 1,
          openComments: 1,
          questionId: null,
        }),
      ],
      waiting: [
        {
          questionId: '20000000-0000-4000-8000-000000000001',
          needsYouItemId: '30000000-0000-4000-8000-000000000001',
          question: 'Tabs or sections?',
          agent: 'juniper',
          ticket: {
            label: 'acme/app#11',
            url: 'https://github.com/acme/app/issues/11',
          },
        },
      ],
    };
  }
}
